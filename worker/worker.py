"""Spark Studio's manually invoked, one-job LTX GPU worker."""
import argparse
import getpass
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

MODEL_ID = "diffusers/LTX-2.3-Distilled-Diffusers"
REVISION = "432e0d3c2d1769aaa4d295f9243f7062bf6b47ee"
WIDTH, HEIGHT, FPS = 512, 288, 24
MAX_ASSET = 10 * 1024 * 1024
MAX_OUTPUT = 40 * 1024 * 1024
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
MIMES = {"image/png", "image/jpeg", "image/webp"}


def site_origin(value):
    parts = urlsplit(value.strip())
    if (parts.scheme != "https" or not parts.hostname or parts.username or parts.password
            or parts.path not in ("", "/") or parts.query or parts.fragment
            or parts.port not in (None, 443)):
        raise ValueError("SITE_URL must be the exact private HTTPS site origin, with no path.")
    return "https://" + parts.netloc.lower()


def safe_id(value):
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise ValueError("Invalid identifier.")
    return value


def validated(job):
    if not isinstance(job, dict):
        raise ValueError("Invalid job.")
    job_id = safe_id(job.get("id"))
    prompt = job.get("prompt")
    negative = job.get("negative_prompt", "")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 8000:
        raise ValueError("Prompt must contain 1–8000 characters.")
    if negative is None:
        negative = ""
    if not isinstance(negative, str) or len(negative) > 8000:
        raise ValueError("Invalid negative prompt.")
    seconds = job.get("seconds")
    if type(seconds) is not int or seconds != 5:
        raise ValueError("Only the 5-second render profile is enabled.")
    if job.get("width") != WIDTH or job.get("height") != HEIGHT:
        raise ValueError("Only 512x288 renders are verified.")
    seed = job.get("seed", 2718)
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError("Seed must be an integer from 0 through 4294967295.")
    assets = job.get("assets", [])
    if not isinstance(assets, list) or len(assets) != 1:
        raise ValueError("The verified profile requires exactly one first-frame reference.")
    asset_id = None
    if assets:
        asset = assets[0]
        if not isinstance(asset, dict) or asset.get("mime") not in MIMES:
            raise ValueError("The first frame must be a PNG, JPEG or WebP image.")
        asset_id = safe_id(asset.get("id"))
    return job_id, prompt.strip(), negative.strip(), seconds, seed, asset_id


class Client:
    def __init__(self, origin, token, session=None):
        self.origin = site_origin(origin)
        if not re.fullmatch(r"[0-9a-f]{64}", token):
            raise ValueError("A job pairing token is required.")
        if session is None:
            import requests
            session = requests.Session()
        self.session = session
        self.token = token
        self.storage_origin = None
        self.upload_url = None
        self.reference_url = None

    def request(self, action, **payload):
        with self.session.post(self.origin + "/api/runtime/video",
                               headers={"Authorization": "Bearer " + self.token},
                               json=dict(action=action, **payload),
                               allow_redirects=False, timeout=(15, 180)) as response:
            if not 200 <= response.status_code < 300:
                raise RuntimeError(f"GPU worker endpoint {action} returned HTTP {response.status_code}.")
            return response.json()

    def claim(self):
        result = self.request("gpu_worker_claim")
        job = result.get("job")
        if job is None:
            return None
        self.storage_origin = site_origin(job["storageOrigin"])
        self.upload_url = self.storage_url(job["uploadUrl"], "/storage/v1/object/upload/sign/")
        if job.get("assets"):
            self.reference_url = self.storage_url(job["assets"][0]["url"], "/storage/v1/object/sign/")
        return job

    def storage_url(self, url, prefix):
        parts = urlsplit(url)
        if (site_origin(parts.scheme + "://" + parts.netloc) != self.storage_origin
                or not parts.path.startswith(prefix) or not parts.query or parts.fragment):
            raise ValueError("Invalid signed storage URL.")
        return url

    def status(self, job_id, progress, message, state="running"):
        message = self.redact(message)
        self.request("gpu_worker_status", jobId=safe_id(job_id), progress=progress,
                     message=message, status=state)
        print(f"[{progress}%] {message}", flush=True)

    def redact(self, message):
        # Avoid printing signed query strings or secrets in network exceptions.
        message = str(message).replace(self.token, "[redacted]")
        for url in (self.upload_url, self.reference_url):
            if url:
                message = message.replace(url, "[signed storage URL]")
        return re.sub(r"(token=)[^&\s]+", r"\1[redacted]", message)[:1200]

    def asset(self, asset_id, destination):
        if safe_id(asset_id) != "reference" or not self.reference_url:
            raise ValueError("Invalid first-frame reference.")
        # No Spark authorization header is sent to storage.
        with self.session.get(self.reference_url, stream=True, allow_redirects=False,
                              timeout=(15, 120)) as response:
            if response.status_code != 200:
                raise RuntimeError(f"Private reference returned HTTP {response.status_code}.")
            mime = response.headers.get("Content-Type", "").split(";")[0].lower()
            if mime not in MIMES and mime != "application/octet-stream":
                raise ValueError("Reference endpoint returned unsupported content.")
            size = 0
            with open(destination, "wb") as out:
                for chunk in response.iter_content(65536):
                    size += len(chunk)
                    if size > MAX_ASSET:
                        raise ValueError("Reference image exceeds 10 MiB.")
                    out.write(chunk)
            if not size:
                raise ValueError("Reference is empty.")

    def upload(self, job_id, filename, digest, media):
        if not self.upload_url:
            raise RuntimeError("Candidate upload has not been authorized.")
        with open(filename, "rb") as body:
            with self.session.put(self.upload_url, data=body,
                                  headers={"Content-Type": "video/mp4", "x-upsert": "false"},
                                  allow_redirects=False, timeout=(15, 180)) as response:
                if not 200 <= response.status_code < 300:
                    raise RuntimeError(f"Candidate upload returned HTTP {response.status_code}.")
        result = self.request("gpu_worker_complete", jobId=safe_id(job_id), sha256=digest)
        if result.get("job", {}).get("status") != "review":
            raise RuntimeError("Server did not verify candidate.")
        print("Server independently verified uploaded candidate, awaiting creative review.", flush=True)


def check_media(filename, seconds):
    path = Path(filename)
    if not 0 < path.stat().st_size <= MAX_OUTPUT:
        raise RuntimeError("Rendered result is empty or exceeds 40 MiB.")
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
        capture_output=True, check=True, text=True, timeout=30)
    metadata = json.loads(probe.stdout)
    video = next((s for s in metadata["streams"] if s["codec_type"] == "video"), {})
    audio = next((s for s in metadata["streams"] if s["codec_type"] == "audio"), {})
    duration = float(metadata["format"]["duration"])
    if (video.get("codec_name") != "h264" or video.get("width") != WIDTH
            or video.get("height") != HEIGHT or video.get("r_frame_rate") != "24/1"
            or audio.get("codec_name") != "aac" or not int(audio.get("channels", 0))
            or abs(duration - seconds) > 0.15):
        raise RuntimeError("FFprobe verification failed: expected H.264 512x288 at 24 fps, AAC audio and requested duration.")
    actual_frames = int(video.get("nb_frames", "0"))
    if actual_frames != seconds * FPS + 1:
        raise RuntimeError(f"Unexpected encoded frame count: {actual_frames}.")
    subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-f", "null", "-"],
                   capture_output=True, check=True, timeout=60)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    return digest, {"duration": duration, "video": video, "audio": audio}


def render(client, job, directory):
    job_id, prompt, negative, seconds, seed, asset_id = job
    image_file = directory / "reference.img"
    if asset_id:
        client.status(job_id, 5, "Downloading first-frame reference.")
        client.asset(asset_id, image_file)
    import torch
    from PIL import Image, ImageOps
    from diffusers import LTX2ConditionPipeline
    from diffusers.quantizers import PipelineQuantizationConfig
    from diffusers.pipelines.ltx2.pipeline_ltx2_condition import LTX2VideoCondition
    from diffusers.pipelines.ltx2.utils import DEFAULT_NEGATIVE_PROMPT, DISTILLED_SIGMA_VALUES
    from diffusers.utils import encode_video
    if not torch.cuda.is_available():
        raise RuntimeError("No CUDA GPU is available. Select an L4 GPU runtime before trying again.")
    if not re.search(r"\bL4\b", torch.cuda.get_device_name(0), re.I):
        raise RuntimeError("The verified profile requires an actual NVIDIA L4 GPU; refusing alternate hardware.")
    Image.MAX_IMAGE_PIXELS = 16_000_000
    conditions = None
    if asset_id:
        with Image.open(image_file) as source:
            if source.format not in {"PNG", "JPEG", "WEBP"} or source.width * source.height > Image.MAX_IMAGE_PIXELS:
                raise ValueError("Unsupported or oversized reference image.")
            ref = ImageOps.fit(ImageOps.exif_transpose(source).convert("RGB"), (WIDTH, HEIGHT),
                               method=Image.Resampling.LANCZOS)
        conditions = [LTX2VideoCondition(frames=ref, index=0, strength=1.0)]
    client.status(job_id, 10, "Loading pinned LTX-2.3 Distilled model (first run may download large weights).")
    q = PipelineQuantizationConfig(
        quant_backend="bitsandbytes_4bit",
        quant_kwargs={"load_in_4bit": True, "bnb_4bit_quant_type": "nf4",
                      "bnb_4bit_compute_dtype": torch.bfloat16},
        components_to_quantize=["transformer", "text_encoder"])
    pipe = LTX2ConditionPipeline.from_pretrained(
        MODEL_ID, revision=REVISION, quantization_config=q, torch_dtype=torch.bfloat16,
        low_cpu_mem_usage=True)
    pipe.enable_model_cpu_offload()
    if hasattr(pipe.vae, "enable_tiling"):
        pipe.vae.enable_tiling()

    def on_step(_pipe, index, _timestep, callback_kwargs):
        # Status updates reflect completed denoising steps, not simulated progress.
        client.status(job_id, 30 + int(50 * (index + 1) / 8), f"Completed denoising step {index + 1}/8.")
        return callback_kwargs

    client.status(job_id, 30, "Rendering synchronized video and native audio.")
    frames, audio = pipe(
        conditions=conditions, prompt=prompt, negative_prompt=negative or DEFAULT_NEGATIVE_PROMPT,
        width=WIDTH, height=HEIGHT, num_frames=seconds * FPS + 1, frame_rate=float(FPS),
        num_inference_steps=8, sigmas=DISTILLED_SIGMA_VALUES, guidance_scale=1.0,
        generator=torch.Generator("cuda").manual_seed(seed), output_type="np", return_dict=False,
        callback_on_step_end=on_step)
    client.status(job_id, 85, "Encoding generated frames and native audio.")
    output = directory / "result.mp4"
    encode_video(frames[0], fps=float(FPS), audio=audio[0].float().cpu(),
                 audio_sample_rate=pipe.vocoder.config.output_sampling_rate, output_path=str(output))
    return output


def run_once(client, output_dir):
    job_id = None
    progress = 0
    try:
        raw_job = client.claim()
        if raw_job is None:
            print("No queued job. No GPU model was loaded.", flush=True)
            return None
        job_id = safe_id(raw_job.get("id"))
        job = validated(raw_job)
        output_dir = Path(output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        directory = Path(tempfile.mkdtemp(prefix=job_id + "-", dir=output_dir))
        reference_note = "One first-frame reference; center crop to 16:9." if job[-1] else "Prompt-only render (no visual reference)."
        client.status(job_id, 1, "Claimed render. " + reference_note)
        output = render(client, job, directory)
        progress = 90
        client.status(job_id, progress, "Validating encoded video, audio, duration and SHA-256.")
        digest, media = check_media(output, job[3])
        progress = 95
        client.status(job_id, progress, "Uploading verified MP4. SHA-256: " + digest)
        client.upload(job_id, output, digest, media)
        print(f"Actual MP4: {output}; SHA-256: {digest}", flush=True)
        return output
    except KeyboardInterrupt:
        if job_id:
            try:
                client.status(job_id, progress, "Worker stopped manually.", "failed")
            except Exception:
                pass
        raise
    except Exception as exc:
        message = client.redact(f"{type(exc).__name__}: {exc}")
        print("Worker failed: " + message, flush=True)
        if job_id:
            try:
                client.status(job_id, progress, message, "failed")
            except Exception as status_exc:
                print("Could not report failure: " + client.redact(status_exc), flush=True)
        raise RuntimeError(message) from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", default="spark-worker-results")
    args = parser.parse_args()
    origin = os.environ["SPARK_SITE_URL"]
    token = os.environ["SPARK_JOB_TOKEN"]
    run_once(Client(origin, token), args.output_dir)


if __name__ == "__main__":
    main()
