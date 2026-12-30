import shutil
from huggingface_hub import try_to_load_from_cache
from huggingface_hub.constants import HF_HUB_CACHE

print("FFmpeg in PATH:", shutil.which("ffmpeg"))
print("HF cache:", HF_HUB_CACHE)
print()

MODELS = [
    ("image", "dima806/deepfake_vs_real_image_detection"),
    ("image", "prithivMLmods/Deep-Fake-Detector-v2-Model"),
    ("image", "afsanakaladi/sentinel-deepfake-vit-v2"),
    ("audio", "Vansh180/deepfake-audio-wav2vec2"),
    ("audio", "MelodyMachine/Deepfake-audio-detection-V2"),
    ("email", "Horizon-Labs/phishing-scam-detector-base"),
]

for kind, repo in MODELS:
    cached = try_to_load_from_cache(repo, "config.json")
    status = "CACHED" if isinstance(cached, str) else "MISSING"
    print(f"  {status:8s} [{kind:5s}] {repo}")
