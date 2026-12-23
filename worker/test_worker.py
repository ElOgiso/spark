import tempfile
import os
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from worker import Client, validated, run_once, site_origin
from supervisor import parse_usage, run_once as supervise_once, stop_and_verify, preflight, cli_config, report_cleanup

TOKEN="a"*64
SAMPLE={"id":"a453f223-701c-4c02-b7b8-e223aa903690","prompt":"A woman moves",
        "seconds":5,"width":512,"height":288,"seed":2718,
        "assets":[{"id":"reference","mime":"image/png"}]}


class WorkerTests(unittest.TestCase):
    def test_job(self):
        self.assertEqual(validated(SAMPLE)[-1],"reference")
        for change in ({"seconds":3},{"assets":[]},{"assets":SAMPLE["assets"]*2},{"id":"../bad"}):
            with self.assertRaises(ValueError): validated(dict(SAMPLE,**change))

    def test_origin(self):
        self.assertEqual(site_origin("https://private.example/"),"https://private.example")
        for bad in ("http://private.example","https://private.example/path","https://x@private.example"):
            with self.assertRaises(ValueError): site_origin(bad)

    def test_storage_origin(self):
        client=Client("https://private.example",TOKEN,Mock())
        client.storage_origin="https://storage.example"
        self.assertEqual(client.storage_url("https://storage.example/storage/v1/object/sign/path?token=abc",
                                            "/storage/v1/object/sign/"),
                         "https://storage.example/storage/v1/object/sign/path?token=abc")
        with self.assertRaises(ValueError):
            client.storage_url("https://evil.example/storage/v1/object/sign/path?token=abc","/storage/v1/object/sign/")

    def test_failure_no_fake_upload(self):
        client=Mock()
        client.claim.return_value=SAMPLE
        client.redact.side_effect=str
        with tempfile.TemporaryDirectory() as tmp:
            with patch("worker.render",side_effect=RuntimeError("GPU unavailable")):
                with self.assertRaises(RuntimeError): run_once(client,tmp)
        client.upload.assert_not_called()
        self.assertEqual(client.status.call_args.args[-1],"failed")

    def test_no_gpu_if_no_job(self):
        client=Mock()
        client.claim.return_value=None
        with patch("worker.render") as render:
            run_once(client,".")
        render.assert_not_called()


class SupervisorTests(unittest.TestCase):
    def test_secure_wrapper_config(self):
        env={"SPARK_COLAB_CLI_COMMAND_JSON":'["/path/to/python","/secure/wrapper.py"]',
             "SPARK_COLAB_CLI_REQUIRES_UNLOCK":"true","SPARK_COLAB_VAULT_KEY":"opaque-test",
             "SPARK_GPU_SUPERVISOR_TOKEN":"server-token","PATH":"/usr/bin"}
        with patch.dict(os.environ,env,clear=True):
            command,stdin,child_env=cli_config()
        self.assertEqual(command,["/path/to/python","/secure/wrapper.py"])
        self.assertEqual(stdin,"opaque-test\n")
        self.assertNotIn("opaque-test",command)
        self.assertEqual(child_env,{"PATH":"/usr/bin"})

    def test_wrapper_without_unlock_fails_closed(self):
        with patch.dict(os.environ,{"SPARK_COLAB_CLI_REQUIRES_UNLOCK":"true"},clear=True):
            with self.assertRaises(RuntimeError): cli_config()

    def test_usage_observation_does_not_invent_cost(self):
        client=Mock()
        with patch("supervisor.time.time",return_value=20):
            report_cleanup(client,{"id":SAMPLE["id"],"balanceBefore":618.0,"startedAt":0},617.5)
        args=client.action.call_args
        self.assertEqual(args.args[0],"gpu_supervisor_report")
        self.assertEqual(args.kwargs["balanceBefore"],618.0)
        self.assertEqual(args.kwargs["balanceAfter"],617.5)
        self.assertNotIn("usdAmount",args.kwargs)

    def test_usage(self):
        self.assertEqual(parse_usage("Current balance: 618.00 compute units\nActive assignments: 0"),(618,0))
        with self.assertRaises(RuntimeError): parse_usage("unknown")

    def test_low_balance_fail_closed(self):
        with patch("supervisor.cli") as cli:
            cli.return_value.stdout="Current balance: 0.00 compute units\nActive assignments: 0"
            with self.assertRaises(RuntimeError): preflight(10)

    def test_no_queue_does_not_execute_gpu(self):
        client=Mock()
        client.action.return_value={"job":None}
        with tempfile.TemporaryDirectory() as tmp, patch("supervisor.verify_identity"), patch("supervisor.preflight",return_value=618.0), patch("supervisor.execute_job") as run:
            supervise_once(client,tmp,Path("worker.py"),"owner@example.com")
            run.assert_not_called()

    def test_failure_still_stops(self):
        client=Mock()
        client.url="https://private.example"
        client.action.return_value={"job":{"id":SAMPLE["id"],"token":TOKEN}}
        with tempfile.TemporaryDirectory() as tmp, patch("supervisor.verify_identity"), patch("supervisor.preflight",return_value=618.0), patch("supervisor.execute_job",side_effect=RuntimeError("stopped")), patch("supervisor.stop_and_verify",return_value=617.1) as stop:
            with self.assertRaises(RuntimeError):
                supervise_once(client,tmp,Path(__file__).with_name("worker.py"),"owner@example.com")
            stop.assert_called_once_with("spark-gpu-"+SAMPLE["id"])
            client.action.assert_called_with("gpu_supervisor_fail",jobId=SAMPLE["id"])
            self.assertFalse((Path(tmp)/"active.json").exists())

    def test_preserve_recovery_when_stop_unknown(self):
        client=Mock()
        client.url="https://private.example"
        client.action.return_value={"job":{"id":SAMPLE["id"],"token":TOKEN}}
        with tempfile.TemporaryDirectory() as tmp, patch("supervisor.verify_identity"), patch("supervisor.preflight",return_value=618.0), patch("supervisor.execute_job",return_value=0), patch("supervisor.stop_and_verify",side_effect=RuntimeError("unknown cleanup")):
            with self.assertRaises(RuntimeError):
                supervise_once(client,tmp,Path(__file__).with_name("worker.py"),"owner@example.com")
            self.assertTrue((Path(tmp)/"active.json").exists())

    def test_cleanup_scope(self):
        with self.assertRaises(ValueError): stop_and_verify("other-session")


if __name__=="__main__": unittest.main()
