"""Internal, one-job CPU supervisor; uses official Colab CLI only."""
import argparse
import fcntl
import json
import os
import re
import signal
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
SESSION_PREFIX = "spark-gpu-"
DEPS = ["diffusers==0.43.0", "transformers==5.24.1", "accelerate==1.16.0",
        "bitsandbytes==0.51.0", "av==19.1.0", "Pillow", "requests"]
def cli_config():
    raw=os.environ.get("SPARK_COLAB_CLI_COMMAND_JSON",'["colab"]')
    command=json.loads(raw)
    if not isinstance(command,list) or not command or any(not isinstance(a,str) or not a or "\x00" in a for a in command):
        raise ValueError("Configured Colab CLI must be a JSON command vector.")
    unlock=os.environ.get("SPARK_COLAB_VAULT_KEY","")
    if os.environ.get("SPARK_COLAB_CLI_REQUIRES_UNLOCK")=="true" and not unlock:
        raise RuntimeError("Secure Colab wrapper unlock is missing.")
    if unlock and ("\n" in unlock or "\r" in unlock):
        raise ValueError("Invalid Colab wrapper unlock.")
    # No secrets in CLI arguments or inherited environment, only a single private stdin line.
    env={k:v for k,v in os.environ.items() if not k.startswith("SPARK_") and k not in {"SUPABASE_SERVICE_ROLE_KEY","OAI_SITES_AUTHORIZATION"}}
    return command,unlock+"\n" if unlock else "",env


def parse_usage(output):
    balance = re.search(r"Current balance:\s*([\d,]+(?:\.\d+)?)\s+compute units", output)
    assignments = re.search(r"Active assignments:\s*(\d+)", output)
    if not balance or not assignments:
        raise RuntimeError("Could not verify authorized Colab balance/assignments.")
    return float(balance.group(1).replace(",", "")), int(assignments.group(1))


def cli(*args, timeout=90, check=True):
    command,stdin,env=cli_config()
    return subprocess.run([*command,*args],input=stdin,env=env,
                          capture_output=True,text=True,timeout=timeout,check=check)


def verify_identity(expected):
    if not expected or "@" not in expected:
        raise RuntimeError("An explicit authorized Colab account is required.")
    match=re.search(r"^Email:\s*(\S+)",cli("whoami").stdout,re.M)
    if not match or match.group(1).casefold()!=expected.casefold():
        raise RuntimeError("Colab account identity is unverified or does not match configuration.")


def preflight(min_units):
    balance, assignments = parse_usage(cli("usage").stdout)
    if balance < min_units:
        raise RuntimeError("Insufficient authorized compute-unit balance; no runtime started.")
    if assignments != 0:
        raise RuntimeError("Existing Colab assignment detected; no new runtime started.")
    return balance


def stop_and_verify(session):
    if not session.startswith(SESSION_PREFIX) or not UUID.fullmatch(session[len(SESSION_PREFIX):]):
        raise ValueError("Refusing to stop a session outside the Spark job namespace.")
    # colab run usually stops itself; named stop also covers interruptions and failures.
    cli("stop", "-s", session, check=False)
    # Account-level assignment count catches even untracked/orphaned runtimes.
    balance, assignments = parse_usage(cli("usage").stdout)
    if assignments != 0:
        raise RuntimeError("Could not verify zero Colab assignments. Inspect the runtime before retrying.")
    return balance


def origin(value):
    p = urlsplit(value)
    if p.scheme != "https" or not p.hostname or p.username or p.password or p.path not in ("","/") or p.query or p.fragment or p.port not in (443,None):
        raise ValueError("A private HTTPS Spark origin is required.")
    return "https://" + p.netloc


class SupervisorClient:
    def __init__(self, url, token, session=None):
        self.url = origin(url)
        if len(token) < 32 or "\r" in token or "\n" in token:
            raise ValueError("Supervisor credential is missing or invalid.")
        self.token = token
        if session is None:
            import requests
            session = requests.Session()
        self.session = session

    def action(self, action, **kwargs):
        # Supervisor credential never leaves the configured Spark origin.
        with self.session.post(self.url+"/api/runtime/video",
                               headers={"Authorization":"Bearer "+self.token},
                               json={"action":action, **kwargs}, allow_redirects=False,
                               timeout=(15, 120)) as response:
            if not 200 <= response.status_code < 300:
                raise RuntimeError(f"Supervisor {action} returned HTTP {response.status_code}.")
            return response.json()


def state_write(path, value):
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY|os.O_CREAT|os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as out:
        json.dump(value, out)
        out.flush()
        os.fsync(out.fileno())
    os.replace(tmp,path)


def render_script(worker_path, site, job_token, output_dir):
    # A temporary 0600 file contains ONLY a short-lived, job-bound token.
    # Never pass the long-lived supervisor credential, OAuth refresh token or any key via CLI.
    bootstrap = ("import os, subprocess, sys\n"
                 + f"os.environ['SPARK_SITE_URL']={site!r}\n"
                 + f"os.environ['SPARK_JOB_TOKEN']={job_token!r}\n"
                 + f"subprocess.run([sys.executable,'-m','pip','install',*{DEPS!r}],check=True)\n"
                 + "sys.argv=['worker.py','--output-dir','/content/spark-worker-results']\n")
    file_descriptor, filename = tempfile.mkstemp(prefix="spark-job-", suffix=".py", dir=output_dir)
    with os.fdopen(file_descriptor,"w") as out:
        out.write(bootstrap)
        out.write(worker_path.read_text())
    return Path(filename)


def execute_job(session_name, script, timeout, balance_before, reserve, max_units):
    # Hard local wall-clock cap in addition to official CLI idle timeout.
    # Account CU observations can lag; they are a best-effort stop threshold, not an exact spending guarantee.
    command,stdin,env=cli_config()
    proc = subprocess.Popen([*command,"run","--gpu","L4","-s",session_name,"--timeout","600",str(script)],
                            stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,start_new_session=True,text=True,env=env)
    started=time.monotonic()
    try:
        assert proc.stdin is not None
        if stdin:
            proc.stdin.write(stdin)
        proc.stdin.close()
        while True:
            remaining=timeout-(time.monotonic()-started)
            if remaining<=0:
                raise TimeoutError("GPU wall-clock limit reached.")
            try:
                return proc.wait(timeout=min(60,remaining))
            except subprocess.TimeoutExpired:
                if time.monotonic()-started>=timeout:
                    raise TimeoutError("GPU wall-clock limit reached.")
                balance,assignments=parse_usage(cli("usage",timeout=30).stdout)
                if assignments>1 or balance<reserve or balance_before-balance>=max_units:
                    raise RuntimeError("Compute entitlement or observation threshold reached; stopping.")
    except BaseException:
        if proc.poll() is None:
            os.killpg(proc.pid,signal.SIGTERM)
            try:
                proc.wait(timeout=20)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid,signal.SIGKILL)
                proc.wait()
        raise


def report_cleanup(client, prior, balance_after):
    if "balanceBefore" not in prior or "startedAt" not in prior:
        raise RuntimeError("Missing compute baseline; cleanup verified but cost observation unavailable.")
    elapsed=max(0,int(time.time()-prior["startedAt"]))
    client.action("gpu_supervisor_report",jobId=prior["id"],balanceBefore=prior["balanceBefore"],
                  balanceAfter=balance_after,elapsedSeconds=elapsed,cleanupVerified=True)

def run_once(client, state_dir, worker_path, expected_account, min_units=10, wall_seconds=1800, max_units=10):
    if not (1<=min_units<=10000) or not (0.1<=max_units<=10) or not (60<=wall_seconds<=3600):
        raise ValueError("Unsafe supervisor limits.")
    state_dir=Path(state_dir)
    state_dir.mkdir(mode=0o700,parents=True,exist_ok=True)
    if state_dir.stat().st_mode & 0o077:
        raise RuntimeError("Supervisor state directory must be private (chmod 700).")
    state=state_dir/"active.json"
    with open(state_dir/"lock","a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        verify_identity(expected_account)
        if state.exists():
            prior=json.loads(state.read_text())
            if not UUID.fullmatch(prior["id"]) or prior["session"]!=SESSION_PREFIX+prior["id"]:
                raise RuntimeError("Invalid recovery state; manual reconciliation required.")
            balance_after=stop_and_verify(prior["session"])
            report_cleanup(client,prior,balance_after)
            client.action("gpu_supervisor_fail",jobId=prior["id"])
            for script in state_dir.glob("spark-job-*.py"):
                script.unlink()
            state.unlink()
            print("Previous interrupted job reconciled; no replacement GPU allocated.")
            return
        balance_before=preflight(min_units+max_units)
        job=client.action("gpu_supervisor_claim").get("job")
        if job is None:
            print("No queued production job; GPU not allocated.")
            return
        job_id=job["id"]
        token=job["token"]
        if not UUID.fullmatch(job_id) or not re.fullmatch(r"[0-9a-f]{64}",token):
            raise RuntimeError("Invalid job lease.")
        session_name=SESSION_PREFIX+job_id
        prior={"id":job_id,"session":session_name,"balanceBefore":balance_before,"startedAt":time.time()}
        state_write(state,prior)
        script=None
        try:
            # Recheck allocation entitlement immediately before starting.
            verify_identity(expected_account)
            balance_before=preflight(min_units+max_units)
            prior.update(balanceBefore=balance_before,startedAt=time.time())
            state_write(state,prior)
            script=render_script(Path(worker_path),client.url,token,state_dir)
            result=execute_job(session_name,script,wall_seconds,balance_before,min_units,max_units)
            if result:
                raise RuntimeError("Colab job exited unsuccessfully.")
        finally:
            if script:
                script.unlink(missing_ok=True)
            # Do not clear recovery state until actual assignment absence is confirmed.
            verify_identity(expected_account)
            balance_after=stop_and_verify(session_name)
            report_cleanup(client,prior,balance_after)
            # No-op on completed review/cancelled jobs; otherwise records failed rather than pretending success.
            client.action("gpu_supervisor_fail",jobId=job_id)
            state.unlink()
        print("GPU run finished; zero active Colab assignments confirmed.")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state-dir",required=True)
    parser.add_argument("--min-units",type=float,default=10)
    parser.add_argument("--wall-seconds",type=int,default=1800)
    parser.add_argument("--max-units",type=float,default=10)
    args=parser.parse_args()
    if os.environ.get("SPARK_GPU_SUPERVISOR_ENABLED")!="true":
        raise SystemExit("GPU supervisor disabled (staging default).")
    if not (1<=args.min_units<=10000) or not (0.1<=args.max_units<=10) or args.wall_seconds<60 or args.wall_seconds>3600:
        raise SystemExit("Unsafe supervisor limits.")
    # Convert SIGTERM to cleanup-path exception.
    signal.signal(signal.SIGTERM,lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    client=SupervisorClient(os.environ["SPARK_SITE_URL"],os.environ["SPARK_GPU_SUPERVISOR_TOKEN"])
    run_once(client,args.state_dir,Path(__file__).with_name("worker.py"),os.environ["SPARK_COLAB_ACCOUNT_EMAIL"],args.min_units,args.wall_seconds,args.max_units)


if __name__=="__main__":
    main()
