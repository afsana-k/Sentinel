"""Backup detector for fully AI-made pictures, used only when the outside detectors have no free checks left.

Model: OpenFake SwinV2-base (ai-picture-model/, CC-BY-NC-4.0: non-commercial use only; see its README).
Runs on this laptop, no limit. Our own test on 2026-12-26, all WhatsApp / messenger quality:
  photos  at 0.80: caught 46 of 80 modern AI pictures, wrongly flagged 0 of 80 real photos
  videos  at 0.75 (middle score of 5 frames): caught 4 of 20 AI videos, wrongly flagged 0 of 31 real videos
So a high score is a real warning and a low score means nothing: it can never call anything real.
One clear case counts as a "fake" verdict: a video where ALL 5 frames score 0.90 or more ("sure"). In the same test that
was 2 of 20 AI videos and 0 of 31 real ones; no real video had more than one frame that high.
"""
import os
import threading

FOLDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ai-picture-model")
PHOTO_LIMIT = 0.80
VIDEO_LIMIT = 0.75
VIDEO_FRAMES = 5
SURE_EACH = 0.90        # videos only: every frame must reach this
_lock = threading.Lock()
_loaded = None


def _load():
    """Loaded on first use only, so it costs no memory while Sightengine is available."""
    global _loaded
    with _lock:
        if _loaded is None:
            from transformers import AutoImageProcessor, AutoModelForImageClassification
            _loaded = (AutoImageProcessor.from_pretrained(FOLDER, local_files_only=True),
                       AutoModelForImageClassification.from_pretrained(FOLDER, local_files_only=True).eval())
    return _loaded


def scores(images):
    import torch
    processor, model = _load()
    with torch.no_grad():
        logits = model(**processor(images=[i.convert("RGB") for i in images], return_tensors="pt")).logits
    return [float(x) for x in (logits / 2.0).softmax(-1)[:, 1]]   # /2: the setting the model's makers use


def check(images, video=False):
    """{"score": 0-100, "strong": bool} for one photo or a video's frames, or None when it can't run."""
    if not images:
        return None
    try:
        got = sorted(scores(images))
    except Exception as e:
        print(f"ℹ️ backup AI-picture model skipped: {e}")
        return None
    n = len(got)
    middle = got[n // 2] if n % 2 else (got[n // 2 - 1] + got[n // 2]) / 2
    return {"score": min(99, round(middle * 100)), "strong": middle >= (VIDEO_LIMIT if video else PHOTO_LIMIT),
            "sure": bool(video and n >= VIDEO_FRAMES and got[0] >= SURE_EACH), "lowest": min(99, round(got[0] * 100)), "frames": n}
