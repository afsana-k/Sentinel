"""
Sentinel AI — Model Server
"""
from flask import Flask, request, jsonify
from flask_cors import CORS
from transformers import (
    AutoImageProcessor,
    AutoModelForImageClassification,
    AutoFeatureExtractor,
    AutoModelForAudioClassification,
    pipeline,
)
from PIL import Image
import socket
import torch
import io
import base64
import pickle
import re
import subprocess
import os
import numpy as np
import tempfile
import traceback
import shutil
from urllib.parse import urlparse
import ffmpeg
import soundfile as sf
import cv2
import requests
import time
from concurrent.futures import ThreadPoolExecutor
import behaviour
BEHAVIOUR_TIMEOUT = 90   # seconds; behaviour checks are left out if they take longer
VIDEO_FRAMES_MIN, VIDEO_FRAMES_MAX = 20, 48   # moments checked by Sentinel's own model (free, local)
BEHAVIOUR_WEIGHT = 0.15   # share of the face-behaviour score in the overall video score (raise only)
from link_reasons import model_clues, site_exists   # why a link got its score
import ai_picture      # backup detector for AI-made pictures, when the outside ones have no checks left
import video_voice     # voice check across a video's whole soundtrack
import sender_check   # was an email really sent by the address it shows?
from official_links import clean_link, is_official, forwards_elsewhere   # links found inside emails
import video_rules   # when a stretch of moments makes the video "fake", and when to take a second look

# ============================================================
#  SIGHTENGINE (premade deepfake + AI-generated detector)
#  Keys live in model-server/.env:
#     SIGHTENGINE_API_USER=...
#     SIGHTENGINE_API_SECRET=...
#  Without keys (or when the API fails / quota is used up) the
#  server falls back to Sentinel's own model (v3) automatically.
# ============================================================
def _load_env_file(path):
    """Read KEY=VALUE lines from a .env file into os.environ (existing env vars win)."""
    if not os.path.exists(path):
        return
    with open(path, "r", encoding="utf-8-sig") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key, value = key.strip(), value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value

_load_env_file(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

SIGHTENGINE_URL = "https://api.sightengine.com/1.0/check.json"
SIGHTENGINE_USER = os.environ.get("SIGHTENGINE_API_USER", "").strip()
SIGHTENGINE_SECRET = os.environ.get("SIGHTENGINE_API_SECRET", "").strip()
SIGHTENGINE_ENABLED = bool(SIGHTENGINE_USER and SIGHTENGINE_SECRET)
SIGHTENGINE_VIDEO_FRAMES = 10      # face frames per video sent to Sightengine (10 catches short face-swap moments; uses 2x the free daily limit)
SIGHTENGINE_VIDEO_MODELS = "deepfake,genai"    # videos: face swap + AI-generated (2 operations per checked moment)
SIGHTENGINE_IMAGE_MODELS = "deepfake,genai"    # images: face swap + AI-generated
SIGHTENGINE_CACHE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sightengine_cache.json")
SIGHTENGINE_MAX_BYTES = 11 * 1024 * 1024   # their image limit is 12 MB
VIDEO_AUDIO_MAX_SECONDS = 15 * 60   # soundtrack read from a video; short pieces with talking are checked (see video_voice.py)
SIGHTENGINE_WEIGHT = 0.70   # final score = 70% premium detector + 30% Sentinel v3 (v3 still catches older-style deepfakes)

# ---- Reality Defender: backup premium detector, used when Sightengine is unavailable ----
#  Key lives in model-server/.env:  REALITY_DEFENDER_API_KEY=...
#  Free plan = images only, so video frames are sent as images.
REALITY_DEFENDER_URL = "https://api.prd.realitydefender.xyz"
REALITY_DEFENDER_KEY = os.environ.get("REALITY_DEFENDER_API_KEY", "").strip()
REALITY_DEFENDER_ENABLED = bool(REALITY_DEFENDER_KEY)
REALITY_DEFENDER_TIMEOUT = 90   # seconds to wait for one result

# Without any premium detector result, Sentinel's own model alone is not reliable
# enough on real-world videos, so the verdict is shown as "Uncertain" instead.
REQUIRE_PREMIUM_FOR_VERDICT = True
# Videos need Sightengine for a real/fake verdict (Reality Defender's free photo
# model is not reliable on video frames).
VIDEO_VERDICT_NEEDS_SIGHTENGINE = True
PREMIUM_ENABLED = SIGHTENGINE_ENABLED or REALITY_DEFENDER_ENABLED
PREMIUM_NAMES = {"sightengine": "Sightengine", "realitydefender": "Reality Defender"}

GENERATOR_NAMES = {
    "cosmos": "Cosmos", "dalle": "DALL-E", "firefly": "Firefly", "flux": "Flux", "gan": "GAN / StyleGAN",
    "gpt": "GPT", "grok": "Grok", "hidream": "HiDream", "higgsfield": "HiggsField", "hunyuan": "Hunyuan",
    "ideogram": "Ideogram", "kling": "Kling", "imagen": "Imagen / Nano Banana", "krea": "Krea",
    "mai": "MAI-Image", "midjourney": "Midjourney", "qwen": "Qwen", "recraft": "Recraft", "reve": "Reve",
    "seedream": "Seedream", "stable_diffusion": "Stable Diffusion", "vidu": "Vidu", "wan": "Wan",
    "z_image": "Z-Image", "other": "Other generators",
}


def _jpeg_bytes_for_api(pil_img, max_side=2048):
    """Encode an image as JPEG under Sightengine's size limit."""
    img = pil_img.convert("RGB")
    if max(img.size) > max_side:
        img.thumbnail((max_side, max_side))
    for quality in (92, 85, 75):
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=quality)
        if buf.tell() <= SIGHTENGINE_MAX_BYTES:
            return buf.getvalue()
    return buf.getvalue()


# ---- remember results by file fingerprint (SHA-256), so re-scans cost nothing ----
import hashlib
import json
import threading

_se_lock = threading.Lock()
try:
    with open(SIGHTENGINE_CACHE_PATH, "r", encoding="utf-8") as _fh:
        _se_cache = json.load(_fh)
except Exception:
    _se_cache = {}


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def se_cache_get(key):
    with _se_lock:
        return _se_cache.get(key)


def se_cache_put(key, value):
    with _se_lock:
        _se_cache[key] = value
        if len(_se_cache) > 5000:               # keep the file small
            for old in list(_se_cache)[:1000]:
                _se_cache.pop(old, None)
        try:
            tmp = SIGHTENGINE_CACHE_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(_se_cache, fh)
            os.replace(tmp, SIGHTENGINE_CACHE_PATH)
        except Exception as e:
            print(f"⚠️ could not save Sightengine cache: {e}")


def sightengine_check(pil_img, timeout=25, models="deepfake,genai"):
    """
    Ask Sightengine for deepfake (+ AI-generated) scores on one image.
    Returns {"deepfake", "aiGenerated", "generators": {key: score}} or {"error": "..."}.
    """
    if not SIGHTENGINE_ENABLED:
        return {"error": "Sightengine keys not set"}
    payload = _jpeg_bytes_for_api(pil_img)
    for attempt in range(3):
        try:
            r = requests.post(
                SIGHTENGINE_URL,
                files={"media": ("frame.jpg", payload, "image/jpeg")},
                data={"models": models, "api_user": SIGHTENGINE_USER, "api_secret": SIGHTENGINE_SECRET},
                timeout=timeout,
            )
            out = r.json()
        except Exception as e:
            if attempt < 2:
                continue
            return {"error": f"Sightengine request failed: {e}"}

        if out.get("status") == "success":
            t = out.get("type", {}) or {}
            return {
                "deepfake": float(t.get("deepfake", 0.0) or 0.0),
                "aiGenerated": float(t.get("ai_generated", 0.0) or 0.0),
                "generators": {k: float(v or 0.0) for k, v in (t.get("ai_generators") or {}).items()},
            }

        err = out.get("error", {}) or {}
        # code 33 = throttled: wait and retry. Everything else (bad keys, quota used up...) -> give up.
        if err.get("code") == 33 and attempt < 2:
            time.sleep(1.5 * (attempt + 1))
            continue
        return {"error": f"Sightengine {err.get('type', 'error')} ({err.get('code')}): {err.get('message', 'unknown')}"}
    return {"error": "Sightengine: no response"}


_RD_FALLBACK_SCORES = {"AUTHENTIC": 0.20, "SUSPICIOUS": 0.50, "FAKE": 0.85}


def realitydefender_check(pil_img, timeout=REALITY_DEFENDER_TIMEOUT):
    """
    Ask Reality Defender to score one image (upload, then poll for the result).
    Returns {"deepfake", "aiGenerated", "generators"} like sightengine_check, or {"error": "..."}.
    Reality Defender gives one overall "manipulated" score, stored as "deepfake".
    """
    if not REALITY_DEFENDER_ENABLED:
        return {"error": "Reality Defender key not set"}
    payload = _jpeg_bytes_for_api(pil_img)
    headers = {"X-API-KEY": REALITY_DEFENDER_KEY}
    try:
        r = requests.post(
            f"{REALITY_DEFENDER_URL}/api/files/aws-presigned",
            headers={**headers, "Content-Type": "application/json"},
            json={"fileName": "frame.jpg", "fileSize": len(payload)},
            timeout=20,
        )
        out = r.json() if r.content else {}
        if r.status_code != 200:
            return {"error": f"Reality Defender {out.get('code') or r.status_code}: {out.get('message', 'upload refused')}"}
        signed_url = (out.get("response") or {}).get("signedUrl")
        request_id = out.get("requestId") or out.get("mediaId")
        if not signed_url or not request_id:
            return {"error": "Reality Defender: no upload URL returned"}

        up = requests.put(signed_url, data=payload, headers={"Content-Type": "application/octet-stream"}, timeout=30)
        if up.status_code != 200:
            return {"error": f"Reality Defender upload failed ({up.status_code})"}

        deadline = time.time() + timeout
        wait = 2.0
        while time.time() < deadline:
            time.sleep(wait)
            wait = min(wait + 1.0, 5.0)
            g = requests.get(f"{REALITY_DEFENDER_URL}/api/media/users/{request_id}", headers=headers, timeout=20)
            if g.status_code != 200:
                continue
            res = g.json()
            status = res.get("overallStatus") or (res.get("resultsSummary") or {}).get("status")
            if status in ("ANALYZING", "DOWNLOADING", None):
                continue
            if status in _RD_FALLBACK_SCORES:
                final = ((res.get("resultsSummary") or {}).get("metadata") or {}).get("finalScore")
                score = float(final) / 100.0 if isinstance(final, (int, float)) and final >= 0 else _RD_FALLBACK_SCORES[status]
                return {"deepfake": float(np.clip(score, 0.0, 1.0)), "aiGenerated": 0.0, "generators": {}}
            return {"error": f"Reality Defender could not evaluate this frame ({status})"}
        return {"error": "Reality Defender: timed out waiting for the result"}
    except Exception as e:
        return {"error": f"Reality Defender request failed: {e}"}


def premium_check(pil_img, models, rd_img=None, rd_cache_key=None):
    """
    Sightengine first; if it fails (daily limit, outage...), Reality Defender. Adds "provider".
    rd_img: a different picture for Reality Defender (video: the enlarged face crop).
    rd_cache_key: remember the Reality Defender result, so a re-scan costs no scans.
    """
    errors = []
    if SIGHTENGINE_ENABLED:
        res = sightengine_check(pil_img, models=models)
        if "error" not in res:
            return {**res, "provider": "sightengine"}
        errors.append(res["error"])
    if REALITY_DEFENDER_ENABLED:
        cached = se_cache_get(rd_cache_key) if rd_cache_key else None
        if cached is not None:
            return {**cached, "provider": "realitydefender", "fromCache": True,
                    "primaryError": errors[0] if errors else None}
        res = realitydefender_check(rd_img if rd_img is not None else pil_img)
        if "error" not in res:
            if rd_cache_key:
                se_cache_put(rd_cache_key, res)
            return {**res, "provider": "realitydefender", "primaryError": errors[0] if errors else None}
        errors.append(res["error"])
    return {"error": " | ".join(errors) if errors else "No premium detector keys set"}


def generator_list(generators, top=8):
    """Turn {'midjourney': 0.1, ...} into a sorted list for the website."""
    items = [{"key": k, "name": GENERATOR_NAMES.get(k, k.replace("_", " ").title()), "score": round(v * 100)}
             for k, v in (generators or {}).items()]
    items.sort(key=lambda x: x["score"], reverse=True)
    return items[:top]

# ============================================================
#  FLASK APP
# ============================================================
app = Flask(__name__)
CORS(app)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# ============================================================
#  FACE DETECTOR — YuNet (see face_finder.py)
# ============================================================
import face_finder   # YuNet; explains itself in face_finder.py


def crop_to_face(pil_img, padding=0.35):
    """Detect and crop to largest face. Returns (image, found)."""
    try:
        arr = np.array(pil_img.convert("RGB"))
        faces = face_finder.find_faces(cv2.cvtColor(arr, cv2.COLOR_RGB2BGR), 60)
        if not faces:
            return pil_img, False
        x, y, bw, bh = faces[0]
        h, w = arr.shape[:2]

        face_area_ratio = (bw * bh) / (w * h)
        if face_area_ratio > 0.35:
            return pil_img, True

        pad_w = int(bw * padding)
        pad_h = int(bh * padding)
        x1 = max(0, x - pad_w)
        y1 = max(0, y - pad_h)
        x2 = min(w, x + bw + pad_w)
        y2 = min(h, y + bh + pad_h)
        if x2 - x1 < 60 or y2 - y1 < 60:
            return pil_img, False
        return pil_img.crop((x1, y1, x2, y2)), True
    except Exception as e:
        print(f"⚠️ face crop failed: {e}")
        return pil_img, False


def detect_video_face_crop(pil_img, padding=0.35):
    try:
        arr = np.array(pil_img.convert("RGB"))
        h, w = arr.shape[:2]
        faces = face_finder.find_faces(cv2.cvtColor(arr, cv2.COLOR_RGB2BGR), 20)
        if not faces:
            return pil_img, False
        x, y, bw, bh = faces[0]
        if (bw * bh) / (w * h) > 0.45:
            return pil_img, True

        pad_w = int(bw * padding)
        pad_h = int(bh * padding)
        x1 = max(0, x - pad_w)
        y1 = max(0, y - pad_h)
        x2 = min(w, x + bw + pad_w)
        y2 = min(h, y + bh + pad_h)
        if x2 - x1 < 40 or y2 - y1 < 40:
            return pil_img, False

        return pil_img.crop((x1, y1, x2, y2)), True
    except Exception as e:
        print(f"⚠️ Video face crop error: {e}")
        return pil_img, False


RD_FACE_MIN_SIDE = 512    # enlarge small faces so the photo model can see detail
RD_FACE_MAX_SIDE = 1024


def face_crop_for_premium(pil_img):
    """Face (with some surroundings), enlarged, for Reality Defender's photo model. Whole frame if no face."""
    crop, found = detect_video_face_crop(pil_img, padding=0.5)
    if not found:
        return pil_img, False
    w, h = crop.size
    scale = 1.0
    if min(w, h) < RD_FACE_MIN_SIDE:
        scale = RD_FACE_MIN_SIDE / min(w, h)
    if max(w, h) * scale > RD_FACE_MAX_SIDE:
        scale = RD_FACE_MAX_SIDE / max(w, h)
    if abs(scale - 1.0) > 0.01:
        crop = crop.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)
    return crop, True


def frequency_artifact_score(pil_image):
    try:
        gray = np.array(pil_image.convert("L").resize((256, 256)), dtype=np.float32)
        f = np.fft.fftshift(np.fft.fft2(gray))
        magnitude = np.log(np.abs(f) + 1e-8)

        h, w = magnitude.shape
        cy, cx = h // 2, w // 2
        Y, X = np.ogrid[:h, :w]
        dist_from_center = np.sqrt((Y - cy) ** 2 + (X - cx) ** 2)

        high_freq_mask = dist_from_center > 100
        high_freq_energy = magnitude[high_freq_mask].mean()

        score = np.clip((high_freq_energy - 5.5) / 2.0, 0.0, 1.0)
        return float(score)
    except Exception as e:
        print(f"⚠️ FFT analysis failed: {e}")
        return 0.5


def has_exif_data(pil_image):
    try:
        exif = pil_image.getexif()
        return len(exif) > 0
    except Exception:
        return False


def get_fake_prob_from_logits(model, probs):
    """Dynamically maps fake probability, fixing the inverted audio labels."""
    id2label = getattr(model.config, "id2label", {}) or {}
    fake_idx, real_idx = None, None

    for idx, lbl in id2label.items():
        l = str(lbl).lower()
        if any(k in l for k in ("fake", "deepfake", "spoof", "synthetic", "artificial", "manipulated")):
            fake_idx = int(idx)
        elif any(k in l for k in ("real", "human", "authentic", "legitimate", "bonafide")):
            real_idx = int(idx)

    if fake_idx is not None and fake_idx < len(probs):
        return float(probs[fake_idx].item())
    if real_idx is not None and real_idx < len(probs):
        return float(1.0 - probs[real_idx].item())
    return float(probs[1].item()) if len(probs) > 1 else float(probs[0].item())


# ============================================================
#  LOAD PREMADE + CUSTOM IMAGE/FRAME ENSEMBLE (V2 REBUILD)
# ============================================================
print("=" * 60)
print("  SENTINEL AI — MODEL SERVER")
print("=" * 60)
print(f"  Device: {DEVICE}")
print(f"  Face crop: {face_finder.NAME or 'disabled'}")
print("\n[1/4] Loading Deepfake Vision Ensemble...")

# V3: Sentinel's own fine-tuned model (model-server/training/train_deepfake_model.ipynb).
# Tested on unseen data: 95% on videos, 93.6% on images (old ensemble: 60% / 52.5%).
SENTINEL_MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sentinel-deepfake-vit-v3")
IMAGE_FAKE_THRESHOLD = 0.50   # same cut-off the model was tested with
VIDEO_FAKE_THRESHOLD = 0.50
UNCERTAIN_BAND = 0.10         # scores within 10% of the cut-off (40-60%) are "inconclusive"

if os.path.isdir(SENTINEL_MODEL_DIR):
    ENSEMBLE_PATHS = [(SENTINEL_MODEL_DIR, 1.0)]
else:
    print("      ⚠️  sentinel-deepfake-vit-v3 folder not found, falling back to the old V2 ensemble")
    ENSEMBLE_PATHS = [
        ("prithivMLmods/Deep-Fake-Detector-v2-Model", 0.40),
        ("dima806/deepfake_vs_real_image_detection", 0.30),
        ("Wvolf/ViT_Deepfake_Detection", 0.30)
    ]

image_models = []

for _mp, _weight in ENSEMBLE_PATHS:
    try:
        _proc = AutoImageProcessor.from_pretrained(_mp)
        _mdl = AutoModelForImageClassification.from_pretrained(_mp).to(DEVICE)
        _mdl.eval()
        _name = os.path.basename(_mp.rstrip("/\\"))
        print(f"      ✅ Loaded {_name} (weight={_weight}) | id2label={_mdl.config.id2label}")
        image_models.append((_proc, _mdl, _name, _weight))
    except Exception as e:
        print(f"      ⚠️  Failed to load {_mp}: {e}")

if not image_models:
    print("      ❌ No image models loaded")
    image_model = None
    processor = None
else:
    print(f"      Ensemble size: {len(image_models)}")
    image_model = image_models[0][1]
    processor = image_models[0][0]

# ============================================================
#  LOAD RANDOM FOREST URL MODEL
# ============================================================
print("\n[2/4] Loading Random Forest URL classifier...")

url_model = None
url_feature_names = []

try:
    if os.path.exists("url_classifier.pkl") and os.path.exists("url_features.pkl"):
        with open("url_classifier.pkl", "rb") as f:
            url_model = pickle.load(f)
        with open("url_features.pkl", "rb") as f:
            url_feature_names = pickle.load(f)
        print(f"      ✅ URL model loaded ({len(url_feature_names)} features)")
        print(f"      Trees: {len(url_model.estimators_)}")
    else:
        print("      ⚠️  URL model files not found")
except Exception as e:
    print(f"      ⚠️  URL model failed to load: {e}")
    url_model = None
    url_feature_names = []

# ============================================================
#  LOAD AUDIO MODELS
# ============================================================
print("\n[3/4] Loading audio deepfake models...")

audio_models = {}

# Tested 2026-12-22 on 63 clips (30 real, 30 AI voices from 6 TTS tools, 3 of the
# user's own recordings). Old pair (Vansh180 + MelodyMachine) scored ~50%: no better
# than chance. Combined with the "either one says fake" rule these two got 51/63
# right, caught 25/30 AI voices and passed all 3 of the user's real recordings.
AUDIO_MODEL_IDS = {
    "xlsr_large": "Gustking/wav2vec2-large-xlsr-deepfake-audio-classification",
    "in_the_wild": "Om-Parab/distilhubert-finetuned-audio-deepfake-in-the-wild",
}
AUDIO_SR = 16000          # both models expect 16 kHz mono

# Sentinel voice v1: our own detector, trained 2026-12-22 on Google Colab
# (model-server/training/train_voice_model.ipynb). It reads the XLS-R voice fingerprint
# (hidden layers 6/12/18/24 of the xlsr_large model, averaged over the middle 6 s)
# and was trained on ElevenLabs, Kokoro, Hume, Polly, Speechify, Luvvoice, Chatterbox
# and F5-TTS voices plus WhatsApp/phone-quality copies. On voices it never heard it
# caught 97% of AI voices with 3% false alarms, so when it is present it DECIDES the
# verdict; the two older models are shown as second opinions.
SENTINEL_VOICE = None
try:
    _sv = np.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "sentinel-voice-v1", "sentinel-voice-v1.npz"))
    SENTINEL_VOICE = {"w": _sv["w"].astype(np.float64), "b": float(_sv["b"]),
                      "layers": [int(x) for x in _sv["layers"]], "crop_s": float(_sv["crop_s"])}
    print("✅ Sentinel voice v1 loaded")
except Exception as e:
    print(f"⚠️ Sentinel voice v1 not loaded ({e}) - using the two speech models only")
# Speed: every clip is scored on at most 5 slices of 3 s spread across it (15 s of audio),
# so a 10-second clip and a 10-minute voice note take about the same time (~15-20 s on CPU).
# The same slices give the overall score and the score-over-time graph.
# Tested 2026-12-22: 3-second slices caused false alarms on real voices (boat video 65%,
# REAL_human_3 67%), so for now each clip gets ONE check of up to 15 s (the way the models
# were tested). Clips longer than 15 s use the first 15 s. Score-over-time graph needs >= 2
# slices, so it is off until a longer-slice setting is tested.
AUDIO_SLICE_S = 12.0     # same 12 s checks the models were tested with (best accuracy)
AUDIO_MAX_SLICES = 2     # long recordings: 2 checks spread across the clip (keeps scans ~40-50 s max)
AUDIO_QUANTIZE = set()   # compression OFF: it changed some scores (HumeAI 38% -> 55%)

for key, model_id in AUDIO_MODEL_IDS.items():
    try:
        print(f"      📥 {key}: {model_id}")
        fe = AutoFeatureExtractor.from_pretrained(model_id)
        model = AutoModelForAudioClassification.from_pretrained(model_id).to(DEVICE)
        model.eval()
        if key in AUDIO_QUANTIZE and DEVICE == "cpu":
            model = torch.quantization.quantize_dynamic(model, {torch.nn.Linear}, dtype=torch.qint8)
        audio_models[key] = (fe, model)
        print(f"      ✅ {key} ready | id2label={model.config.id2label}")
    except Exception as e:
        print(f"      ⚠️  {key} unavailable: {e}")
        audio_models[key] = None

# ============================================================
#  LOAD SECONDARY PHISHING EMAIL MODEL
# ============================================================
print("\n[4/4] Loading secondary phishing email model...")

secondary_email_model = None
SECONDARY_EMAIL_MODEL_ID = "Horizon-Labs/phishing-scam-detector-base"

try:
    secondary_email_model = pipeline(
        "text-classification",
        model=SECONDARY_EMAIL_MODEL_ID,
        top_k=None,
        device=0 if DEVICE == "cuda" else -1,
    )
    print(f"      ✅ Secondary phishing model ready ({SECONDARY_EMAIL_MODEL_ID})")
except Exception as e:
    print(f"      ⚠️  Secondary phishing model unavailable: {e}")
    secondary_email_model = None

# ============================================================
#  URL FEATURE EXTRACTION
# ============================================================
SUSPICIOUS_TLDS = ['tk', 'ml', 'ga', 'cf', 'gq', 'xyz', 'top', 'work', 'click', 'link', 'loan', 'download']
SHORTENERS = ['bit.ly', 'tinyurl', 'goo.gl', 't.co', 'ow.ly', 'is.gd', 'buff.ly', 'shorturl', 'rebrand.ly', 'cutt.ly']
PHISH_HINTS = ['login', 'signin', 'verify', 'account', 'secure', 'update', 'confirm', 'banking', 'payment', 'wallet']
BRANDS = ['paypal', 'apple', 'microsoft', 'amazon', 'google', 'netflix', 'facebook', 'instagram', 'whatsapp']


TRACKING_PARAM = re.compile(r"(utm_[a-z_]+|fbclid|igshid?|igsh|gclid|gbraid|wbraid|dclid|msclkid|ttclid|twclid|li_fat_id|yclid"
                            r"|mc_cid|mc_eid|_hsenc|_hsmi)=[\w.~+-]*", re.I | re.A)


def without_tracking(url):
    """Drops click-counting codes (utm_source, fbclid...), which make normal links look like phishing. Same list as urlService.js."""
    head, mark, tail = url.partition("#")
    base, q, query = head.partition("?")
    kept = [p for p in query.split("&") if p and not TRACKING_PARAM.fullmatch(p)]
    return (base + ("?" + "&".join(kept) if kept else "") if q else head) + mark + tail


def extract_url_features(url):
    features = {}
    if not re.match(r'^https?://', url, re.I):
        url = 'http://' + url
    try:
        parsed = urlparse(url)
    except Exception:
        parsed = urlparse('http://invalid')

    hostname = parsed.netloc or ''
    path = parsed.path or ''
    full_url = url

    features['length_url'] = len(full_url)
    features['length_hostname'] = len(hostname)
    features['ip'] = 1 if re.match(r'^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}', hostname) else 0
    features['nb_dots'] = full_url.count('.')
    features['nb_hyphens'] = full_url.count('-')
    features['nb_at'] = full_url.count('@')
    features['nb_qm'] = full_url.count('?')
    features['nb_and'] = full_url.count('&')
    features['nb_or'] = full_url.count('|')
    features['nb_eq'] = full_url.count('=')
    features['nb_underscore'] = full_url.count('_')
    features['nb_tilde'] = full_url.count('~')
    features['nb_percent'] = full_url.count('%')
    features['nb_slash'] = full_url.count('/')
    features['nb_star'] = full_url.count('*')
    features['nb_colon'] = full_url.count(':')
    features['nb_comma'] = full_url.count(',')
    features['nb_semicolumn'] = full_url.count(';')
    features['nb_dollar'] = full_url.count('$')
    features['nb_space'] = full_url.count(' ')
    features['nb_www'] = full_url.count('www')
    features['nb_com'] = full_url.count('com')
    features['nb_dslash'] = full_url.count('//')
    features['http_in_path'] = 1 if 'http' in path.lower() else 0
    features['https_token'] = 1 if 'https' in hostname.lower() and not url.startswith('https') else 0

    digits_url = sum(c.isdigit() for c in full_url)
    digits_host = sum(c.isdigit() for c in hostname)
    features['ratio_digits_url'] = digits_url / len(full_url) if full_url else 0
    features['ratio_digits_host'] = digits_host / len(hostname) if hostname else 0
    features['punycode'] = 1 if 'xn--' in hostname.lower() else 0
    features['port'] = 1 if ':' in hostname and re.search(r':\d+', hostname) else 0

    tld = hostname.split('.')[-1].lower() if '.' in hostname else ''
    features['tld_in_path'] = 1 if tld and tld in path.lower() else 0

    parts = hostname.split('.')
    features['tld_in_subdomain'] = 1 if len(parts) >= 3 and tld in parts[:-2] else 0
    features['abnormal_subdomain'] = 1 if len(parts) > 4 else 0
    features['nb_subdomains'] = max(0, len(parts) - 2)
    features['prefix_suffix'] = 1 if '-' in hostname else 0
    features['shortening_service'] = 1 if any(s in hostname.lower() for s in SHORTENERS) else 0
    features['path_extension'] = 1 if re.search(r'\.(exe|zip|rar|scr|bat|cmd|js|jar|msi|apk)(\?|$)', path, re.I) else 0

    words = [w for w in re.split(r'[\W_]+', full_url) if w]
    words_host = [w for w in re.split(r'[\W_]+', hostname) if w]
    words_path = [w for w in re.split(r'[\W_]+', path) if w]

    features['length_words_raw'] = len(words)
    features['shortest_words_raw'] = min([len(w) for w in words], default=0)
    features['shortest_word_host'] = min([len(w) for w in words_host], default=0)
    features['shortest_word_path'] = min([len(w) for w in words_path], default=0)
    features['longest_words_raw'] = max([len(w) for w in words], default=0)
    features['longest_word_host'] = max([len(w) for w in words_host], default=0)
    features['longest_word_path'] = max([len(w) for w in words_path], default=0)
    features['avg_words_raw'] = sum(len(w) for w in words) / len(words) if words else 0
    features['avg_word_host'] = sum(len(w) for w in words_host) / len(words_host) if words_host else 0
    features['avg_word_path'] = sum(len(w) for w in words_path) / len(words_path) if words_path else 0

    max_repeat = 0
    current = 1
    for i in range(1, len(full_url)):
        if full_url[i] == full_url[i - 1]:
            current += 1
            max_repeat = max(max_repeat, current)
        else:
            current = 1
    features['char_repeat'] = max_repeat

    features['phish_hints'] = sum(1 for hint in PHISH_HINTS if hint in full_url.lower())
    features['domain_in_brand'] = 1 if any(b in hostname.lower() for b in BRANDS) else 0
    features['brand_in_subdomain'] = 1 if len(parts) >= 3 and any(b in parts[-3].lower() for b in BRANDS) else 0
    features['brand_in_path'] = 1 if any(b in path.lower() for b in BRANDS) else 0
    features['suspecious_tld'] = 1 if tld in SUSPICIOUS_TLDS else 0

    return features


# ============================================================
#  IMAGE & VIDEO FRAME INFERENCE
# ============================================================
def score_pil_with_ensemble(target_img):
    """Returns (weighted_fake_prob, dict_of_model_fake_probs)."""
    weighted_sum = 0.0
    weight_total = 0.0
    per_model = {}

    for _proc, _mdl, _name, _weight in image_models:
        inputs = _proc(images=target_img, return_tensors="pt").to(DEVICE)
        with torch.no_grad():
            probs = torch.nn.functional.softmax(_mdl(**inputs).logits, dim=-1)[0]
        p_fake = float(np.clip(get_fake_prob_from_logits(_mdl, probs), 0.0, 1.0))
        per_model[_name] = p_fake
        weighted_sum += p_fake * _weight
        weight_total += _weight

    fused = float(np.clip(weighted_sum / max(weight_total, 1e-6), 0.0, 1.0))
    return fused, per_model


def score_pil_batch(images, batch_size=10):
    """Same as score_pil_with_ensemble, for many images at once (faster on CPU)."""
    out = []
    for start in range(0, len(images), batch_size):
        chunk = images[start:start + batch_size]
        per_model_lists = {}
        for _proc, _mdl, _name, _weight in image_models:
            inputs = _proc(images=chunk, return_tensors="pt").to(DEVICE)
            with torch.no_grad():
                probs = torch.nn.functional.softmax(_mdl(**inputs).logits, dim=-1)
            per_model_lists[_name] = [float(np.clip(get_fake_prob_from_logits(_mdl, probs[i]), 0.0, 1.0))
                                      for i in range(len(chunk))]
        for i in range(len(chunk)):
            per_model = {name: vals[i] for name, vals in per_model_lists.items()}
            w_total = sum(w for _, _, _, w in image_models)
            fused = sum(per_model[n] * w for _, _, n, w in image_models) / max(w_total, 1e-6)
            out.append((float(np.clip(fused, 0.0, 1.0)), per_model))
    return out


def vit_predict_pil(pil_image):
    if not image_models:
        return None

    cropped, face_found = crop_to_face(pil_image)
    inference_image = cropped if face_found else pil_image

    avg_fake, per_model_map = score_pil_with_ensemble(inference_image)
    avg_real = 1.0 - avg_fake

    per_model = []
    for _, _, _name, _base_weight in image_models:
        f = per_model_map.get(_name, avg_fake)
        r = 1.0 - f
        per_model.append({
            "model": _name,
            "fake": f,
            "real": r,
            "weight": _base_weight,
            "verdict": "fake" if f >= 0.5 else "real",
            "confidence": round(max(f, r) * 100),
            "fakeScore": round(f * 100),
        })

    return {
        "predicted_label": "fake" if avg_fake >= avg_real else "real",
        "confidence": max(avg_fake, avg_real),
        "fake_score": avg_fake,
        "real_score": avg_real,
        "face_detected": face_found,
        "per_model": per_model,
    }


# ============================================================
#  FRAME EXTRACTION
# ============================================================
def detect_picture_area(video_path, duration=None):
    """Find the real picture inside black bars (e.g. a widescreen film inside a vertical phone video).

    Returns an ffmpeg crop "w:h:x:y", or None when the bars are small. Looks at frames spread across the whole
    video and keeps the union of what it finds, so dark scenes don't shrink the area.
    """
    try:
        info = ffmpeg.probe(video_path)
        duration = duration or float(info["format"]["duration"])
        rate = min(2.0, 40.0 / max(duration, 1.0))
        # In longer videos only the key frames are read, which is far quicker. Short clips have too few of them.
        for quick in ((True, False) if duration >= 30 else (False,)):
            r = subprocess.run(["ffmpeg", "-v", "info", *(["-skip_frame", "nokey"] if quick else []), "-i", video_path, "-an",
                                "-vf", "cropdetect=24:2:0" if quick else f"fps={rate:.4f},cropdetect=24:2:0",
                                "-fps_mode", "passthrough", "-f", "null", "-"], capture_output=True, text=True, timeout=60)
            if quick and len(set(re.findall(r"pts_time:([\d.]+)", r.stderr))) < 6:
                continue
            boxes = []
            for m in re.finditer(r"crop=(\d+):(\d+):(\d+):(\d+)", r.stderr):
                w, h, x, y = map(int, m.groups())
                if w > 16 and h > 16:
                    boxes.append((x, y, x + w, y + h))
            break
        vs = next(st for st in info["streams"] if st.get("codec_type") == "video")
        W, H = int(vs["width"]), int(vs["height"])
        if len(boxes) < 3:
            return None
        x1 = min(b[0] for b in boxes); y1 = min(b[1] for b in boxes)
        x2 = max(b[2] for b in boxes); y2 = max(b[3] for b in boxes)
        w, h = (x2 - x1) // 2 * 2, (y2 - y1) // 2 * 2
        if w * h > 0.85 * W * H or w < 64 or h < 64:
            return None
        print(f"🔲 Black bars found: using the {w}x{h} picture inside the {W}x{H} frame")
        return f"{w}:{h}:{x1}:{y1}"
    except Exception as e:
        print(f"ℹ️ Black-bar check skipped: {e}")
        return None


def extract_frames_png(video_path, num_frames=20, temp_dir=None, crop=None):
    out_dir = tempfile.mkdtemp(prefix="sentinel_frames_", dir=temp_dir)
    crop_vf = f"crop={crop}," if crop else ""

    try:
        probe = ffmpeg.probe(video_path)
        duration = float(probe['format']['duration'])
        if duration <= 0:
            duration = 1.0
    except Exception as e:
        print(f"⚠️ Could not probe video: {e}")
        return out_dir, []

    timestamps = [duration * (i + 0.5) / num_frames for i in range(num_frames)]

    # Fast path: one decoding pass (GPU-assisted where available) that writes all frames.
    # Frame i lands at duration * (i + 0.5) / num_frames, the same spots as the fallback below.
    try:
        (
            ffmpeg
            .input(video_path, ss=round(duration / (2 * num_frames), 3), hwaccel="auto")
            .output(
                os.path.join(out_dir, "frame_%04d.png"),
                vf=(f"{crop_vf}fps={num_frames}/{duration:.3f}:round=up:start_time=0,"
                    "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'"),
                an=None,
                start_number=0,
                pix_fmt="rgb24",
                compression_level=1,   # same pixels, only a bigger temporary file: saves much time
                **{"frames:v": num_frames},
            )
            .overwrite_output()
            .run(quiet=True)
        )
        frames = sorted(
            os.path.join(out_dir, f) for f in os.listdir(out_dir)
            if f.startswith("frame_") and f.endswith(".png") and os.path.getsize(os.path.join(out_dir, f)) > 0
        )
        if len(frames) >= max(1, num_frames // 2):
            print(f"🎬 Extracted {len(frames)}/{num_frames} frames (single pass)")
            return out_dir, frames
    except Exception as e:
        print(f"ℹ️ single-pass frame extraction failed, using per-frame seeking: {e}")
    for f in os.listdir(out_dir):
        try:
            os.remove(os.path.join(out_dir, f))
        except OSError:
            pass

    def _grab(i_ts):
        i, ts = i_ts
        out_path = os.path.join(out_dir, f"frame_{i:04d}.png")
        try:
            (
                ffmpeg
                .input(video_path, ss=ts)
                .output(out_path, **({'vf': f"crop={crop}"} if crop else {}), **{
                    'frames:v': 1,
                    'pix_fmt': 'rgb24',
                    'update': 1,
                })
                .overwrite_output()
                .run(quiet=True)
            )
            if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
                return out_path
        except Exception as e:
            print(f"⚠️ frame at {ts:.2f}s failed: {e}")
        return None

    # several ffmpeg processes at once (each one seeks to its own timestamp)
    with ThreadPoolExecutor(max_workers=4) as pool:
        frames = [fp for fp in pool.map(_grab, list(enumerate(timestamps))) if fp]

    print(f"🎬 Extracted {len(frames)}/{num_frames} frames")
    return out_dir, frames


# ============================================================
#  AUDIO
# ============================================================
def load_audio_16k(audio_path):
    """Mono float32 audio at 16 kHz, or None if the file can't be read."""
    try:
        audio, sr = sf.read(audio_path, dtype="float32", always_2d=False)
        if audio.ndim > 1:
            audio = audio.mean(axis=1)
        if int(sr) != AUDIO_SR:
            # Bug fix: audio used to be passed at its own rate (e.g. 44.1/48 kHz)
            # while the models were told 16 kHz, so they heard distorted speech.
            from scipy.signal import resample_poly
            g = int(np.gcd(int(sr), AUDIO_SR))
            audio = resample_poly(audio, AUDIO_SR // g, int(sr) // g).astype(np.float32)
        return audio
    except Exception as e:
        # Formats soundfile can't read (e.g. M4A/AAC): convert with FFmpeg instead.
        tmp = None
        try:
            tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
            tmp.close()
            (ffmpeg.input(audio_path).output(tmp.name, ac=1, ar=AUDIO_SR, vn=None)
                   .overwrite_output().run(quiet=True))
            audio, _ = sf.read(tmp.name, dtype="float32", always_2d=False)
            return audio if audio.ndim == 1 else audio.mean(axis=1)
        except Exception as e2:
            print(f"⚠️ Audio load failed: {e} / ffmpeg: {e2}")
            return None
        finally:
            if tmp and os.path.exists(tmp.name):
                os.unlink(tmp.name)


def _audio_fake_prob(key, chunk):
    fe, model = audio_models[key]
    inputs = fe(chunk, sampling_rate=AUDIO_SR, return_tensors="pt", padding=True).to(DEVICE)
    with torch.no_grad():
        probs = torch.nn.functional.softmax(model(**inputs).logits, dim=-1)[0]
    return get_fake_prob_from_logits(model, probs)


AUDIO_CURVE_STEP_S = 1.5   # graph point every 1.5 s of the checked audio


def _audio_prob_curve(key, chunk, offset_s=0.0):
    """(fake prob, [(t_seconds, prob)]) from ONE pass of the model.

    Both voice models (wav2vec2 / HuBERT sequence classifiers) average a per-moment
    summary of the audio and then decide. Running the decision on each 1.5 s stretch
    of those per-moment summaries gives a score-over-time curve at no extra cost.
    """
    fe, model = audio_models[key]
    inputs = fe(chunk, sampling_rate=AUDIO_SR, return_tensors="pt").to(DEVICE)
    inputs.pop("attention_mask", None)  # single unpadded clip: plain average
    sentinel = None
    with torch.no_grad():
        base = getattr(model, model.base_model_prefix)
        want_hs = key == "xlsr_large" and SENTINEL_VOICE is not None
        out = base(**inputs, output_hidden_states=want_hs)
        frames = model.projector(out.last_hidden_state)[0]   # (T, D)
        if want_hs:
            sentinel = _sentinel_from_hidden(out.hidden_states, len(chunk), offset_s)
        overall = get_fake_prob_from_logits(
            model, torch.nn.functional.softmax(model.classifier(frames.mean(0, keepdim=True)), dim=-1)[0])
        curve = []
        dur = len(chunk) / AUDIO_SR
        if dur >= 3.0:
            n = min(10, max(2, int(round(dur / AUDIO_CURVE_STEP_S))))
            bounds = np.linspace(0, frames.shape[0], n + 1).astype(int)
            for i in range(n):
                seg = frames[bounds[i]:max(bounds[i + 1], bounds[i] + 1)]
                pr = torch.nn.functional.softmax(model.classifier(seg.mean(0, keepdim=True)), dim=-1)[0]
                t = offset_s + (bounds[i] + bounds[i + 1]) / 2 / frames.shape[0] * dur
                curve.append((round(float(t), 2), get_fake_prob_from_logits(model, pr)))
    return float(overall), curve, sentinel


def _sentinel_from_hidden(hidden_states, n_samples, offset_s):
    """(prob, curve) of Sentinel voice v1 from hidden states the xlsr pass already made.
    Overall = middle 6 s of the slice (as in training); curve = one point per 1.5 s."""
    sv = SENTINEL_VOICE
    T = hidden_states[0].shape[1]
    layers = [hidden_states[l][0].float().cpu().numpy() for l in sv["layers"]]

    def p(s, e):
        x = np.concatenate([h[s:e].mean(0) for h in layers])
        return float(1.0 / (1.0 + np.exp(-(x @ sv["w"] + sv["b"]))))

    crop = int(AUDIO_SR * sv["crop_s"])
    if n_samples > crop:
        st = (n_samples - crop) // 2
        overall = p(int(st / n_samples * T), max(int((st + crop) / n_samples * T), int(st / n_samples * T) + 1))
    else:
        overall = p(0, T)
    curve = []
    dur = n_samples / AUDIO_SR
    if dur >= 3.0:
        n = min(10, max(2, int(round(dur / AUDIO_CURVE_STEP_S))))
        bounds = np.linspace(0, T, n + 1).astype(int)
        for i in range(n):
            t = offset_s + (bounds[i] + bounds[i + 1]) / 2 / T * dur
            curve.append((round(float(t), 2), p(bounds[i], max(bounds[i + 1], bounds[i] + 1))))
    return overall, curve


def _audio_slices(audio):
    """[(start_sample, slice)]: the whole clip if short, else up to 5 evenly spread 3 s slices."""
    win = int(AUDIO_SR * AUDIO_SLICE_S)
    if len(audio) <= win:
        return [(0, audio)]
    n = min(AUDIO_MAX_SLICES, int(np.ceil(len(audio) / win)))
    return [(int(st), audio[int(st):int(st) + win]) for st in np.linspace(0, len(audio) - win, n)]


def score_audio(audio):
    """(fake score 0-1, per-model breakdown, timeline) for 16 kHz mono audio.

    Each model's score is the mean over the slices; the clip score is the MORE
    suspicious of the two models ("either one says fake"). Timeline points use the
    same slices, so the graph costs nothing extra.
    """
    if audio is None or len(audio) < AUDIO_SR // 2:
        return None, [], []
    parts = _audio_slices(audio)
    per_model = {}
    curves = {}
    breakdown = []
    sent_probs, sent_curve = [], []
    for key in AUDIO_MODEL_IDS:
        if not audio_models.get(key):
            continue
        try:
            probs, curve = [], []
            for st, chunk in parts:
                p1, c1, sv1 = _audio_prob_curve(key, chunk, st / AUDIO_SR)
                probs.append(p1)
                curve.extend(c1)
                if sv1 is not None:
                    sent_probs.append(sv1[0])
                    sent_curve.extend(sv1[1])
            curves[key] = curve
        except Exception as e:
            print(f"⚠️ {key} failed: {e}")
            continue
        per_model[key] = probs
        p = float(np.mean(probs))
        breakdown.append({
            "model": key,
            "fakeScore": round(p * 100),
            "verdict": "fake" if p >= 0.5 else "real",
            "confidence": round(max(p, 1 - p) * 100),
        })
    if not per_model:
        return None, breakdown, []
    if sent_probs:
        # Sentinel voice v1 decides (tested far better than the two older models)
        fused = float(np.mean(sent_probs))
        breakdown.insert(0, {
            "model": "sentinel_v1",
            "fakeScore": round(fused * 100),
            "verdict": "fake" if fused >= 0.5 else "real",
            "confidence": round(max(fused, 1 - fused) * 100),
        })
        timeline = [{"t": t, "score": round(sp * 100)} for t, sp in sent_curve] if len(sent_curve) >= 2 else []
        return fused, breakdown, timeline
    fused = max(float(np.mean(v)) for v in per_model.values())
    timeline = []
    if curves and all(len(c) >= 2 for c in curves.values()):
        n = min(len(c) for c in curves.values())
        for i in range(n):
            timeline.append({
                "t": next(iter(curves.values()))[i][0],
                "score": round(max(c[i][1] for c in curves.values()) * 100),
            })
    elif len(parts) >= 2:
        win = int(AUDIO_SR * AUDIO_SLICE_S)
        for i, (st, _) in enumerate(parts):
            timeline.append({
                "t": round((st + win / 2) / AUDIO_SR, 2),
                "score": round(max(v[i] for v in per_model.values()) * 100),
            })
    return fused, breakdown, timeline


def check_video_voice(audio_path):
    """(fake score or None, breakdown, voice details) for a video's soundtrack: up to 5 pieces of 6 s that hold talking."""
    if SENTINEL_VOICE is None or not audio_models.get("xlsr_large"):
        score, breakdown = run_audio_models(audio_path)
        return score, breakdown, None
    audio = load_audio_16k(audio_path)
    points = []
    for st, piece in video_voice.pick_pieces(audio):
        _, _, own = _audio_prob_curve("xlsr_large", piece, st / AUDIO_SR)
        points.append({"t": round(st / AUDIO_SR, 1), "score": own[0]})
    voice = video_voice.judge(points)
    voice["points"] = [{"t": p["t"], "score": round(p["score"] * 100)} for p in points]
    score = voice["score"]
    voice["score"] = None if score is None else round(score * 100)
    if score is None:
        return None, [], voice
    return score, [{"model": "sentinel_v1", "fakeScore": round(score * 100), "verdict": "fake" if score >= 0.5 else "real",
                    "confidence": round(max(score, 1 - score) * 100)}], voice


def run_audio_models(audio_path, audio=None):
    """(fake score, breakdown) for a file; used by the video route for its audio track."""
    if not any(audio_models.values()):
        return None, []
    if audio is None:
        audio = load_audio_16k(audio_path)
    fused, breakdown, _ = score_audio(audio)
    return fused, breakdown


# ============================================================
#  SECONDARY PHISHING EMAIL MODEL INFERENCE
# ============================================================
def predict_secondary_email(text):
    if secondary_email_model is None:
        return {"available": False, "error": "Secondary phishing model not loaded"}
    try:
        truncated = text[:4000]
        raw = secondary_email_model(truncated)
        scores_list = raw[0] if isinstance(raw, list) and raw and isinstance(raw[0], list) else raw
        scores = {item["label"].lower(): float(item["score"]) for item in scores_list}
        top = max(scores_list, key=lambda x: x["score"])
        top_label = top["label"].lower()
        top_score = float(top["score"])

        if top_label == "legitimate":
            mapped_verdict = "safe"
        elif top_label == "fraud":
            mapped_verdict = "phishing"
        elif top_label == "spam":
            mapped_verdict = "suspicious"
        else:
            mapped_verdict = "inconclusive"

        return {
            "available": True,
            "model": SECONDARY_EMAIL_MODEL_ID,
            "verdict": mapped_verdict,
            "rawLabel": top_label,
            "confidence": round(top_score * 100, 2),
            "scores": {k: round(v * 100, 2) for k, v in scores.items()},
        }
    except Exception as e:
        print(f"⚠️ Secondary email inference failed: {e}")
        return {"available": False, "error": str(e)}


# How sure the AI text model must be that an email is fraud before it raises the result.
AI_FRAUD_SUSPICIOUS = 80
AI_FRAUD_MALICIOUS = 95


def apply_ai_to_email_score(score, secondary):
    """Let the AI text model raise the rule score. It can never lower it, and never makes an email
    malicious on its own: the rules must already find it suspicious. Returns (score, raised)."""
    if not secondary or not secondary.get("available"):
        return score, False
    fraud = secondary.get("scores", {}).get("fraud", 0)
    if score < 0.35 and fraud >= AI_FRAUD_SUSPICIOUS:
        return 0.35, True
    if 0.35 <= score < 0.60 and fraud >= AI_FRAUD_MALICIOUS:
        return 0.60, True
    return score, False


# ============================================================
#  ROUTES
# ============================================================
# File Converter (model-server/converter.py): any photo / video / audio / email -> scan-ready format
from converter import bp as converter_bp, eml_to_text
app.register_blueprint(converter_bp)


@app.route("/", methods=["GET"])
def health():
    return jsonify({
        "status": "ok",
        "service": "Sentinel AI Model Server",
        "device": DEVICE,
        "image_models": [n for _, _, n, _ in image_models],
        "face_crop": face_finder.NAME is not None,
        "url_model": "Random Forest (loaded)" if url_model else "not loaded",
        "url_features_count": len(url_feature_names),
        "audio_models": [k for k, v in audio_models.items() if v],
        "secondary_email_model": SECONDARY_EMAIL_MODEL_ID if secondary_email_model is not None else "not loaded",
        "premium_detectors": {"sightengine": SIGHTENGINE_ENABLED, "realitydefender": REALITY_DEFENDER_ENABLED},
    })


@app.route("/predict", methods=["POST"])
def predict_image():
    try:
        if not image_models:
            return jsonify({"error": "Image models not loaded"}), 503
        data = request.get_json()
        if not data or "data" not in data:
            return jsonify({"error": "missing 'data' field"}), 400
        try:
            image_bytes = base64.b64decode(data["data"])
            image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        except Exception as e:
            return jsonify({"error": f"invalid image data: {str(e)}"}), 400

        vit_result = vit_predict_pil(image)
        vit_fake = vit_result["fake_score"] if vit_result else 0.5
        fft_fake = frequency_artifact_score(image)
        exif_found = has_exif_data(image)

        # V3: the verdict comes from the trained model only. FFT is shown as a diagnostic
        # (Step 1 testing showed it measured image sharpness, not manipulation).
        fused_fake = float(np.clip(vit_fake, 0.0, 1.0))

        # V4: Sightengine (premade detector) decides when available; our model is the backup.
        img_cache_key = f"image:{hashlib.sha256(image_bytes).hexdigest()}:{SIGHTENGINE_IMAGE_MODELS}"
        se = se_cache_get(img_cache_key) if PREMIUM_ENABLED else None
        from_cache = se is not None
        if se is None:
            se = premium_check(image, SIGHTENGINE_IMAGE_MODELS)
            if "error" not in se:
                se_cache_put(img_cache_key, se)
        analysis = {
            "engine": "sentinel-v3",
            "sentinelScore": round(vit_fake * 100),
            "imageSize": list(image.size),
            "smallImage": min(image.size) < 256,
        }
        if "error" not in se:
            se_score = max(se["deepfake"], se["aiGenerated"])
            fused_fake = float(np.clip(SIGHTENGINE_WEIGHT * se_score + (1 - SIGHTENGINE_WEIGHT) * vit_fake, 0.0, 1.0))
            provider = se.get("provider", "sightengine")
            analysis.update({
                "engine": provider,
                "premiumName": PREMIUM_NAMES.get(provider, provider),
                "fromCache": from_cache,
                "aiChecked": provider == "sightengine",
                "premiumScore": round(se_score * 100),
                "weights": {"premium": SIGHTENGINE_WEIGHT, "sentinel": round(1 - SIGHTENGINE_WEIGHT, 2)},
                "deepfake": round(se["deepfake"] * 100),
                "aiGenerated": round(se["aiGenerated"] * 100),
                "generators": generator_list(se["generators"]),
            })
            print(f"   • {provider}: deepfake={se['deepfake']:.3f} ai_generated={se['aiGenerated']:.3f} | sentinel-v3={vit_fake:.3f}")
        else:
            analysis["fallbackReason"] = se["error"]
            print(f"   ℹ️ {se['error']} -> using sentinel-v3")

        verdict = ("fake" if fused_fake >= IMAGE_FAKE_THRESHOLD + UNCERTAIN_BAND
                   else "real" if fused_fake <= IMAGE_FAKE_THRESHOLD - UNCERTAIN_BAND else "inconclusive")
        if REQUIRE_PREMIUM_FOR_VERDICT and analysis["engine"] == "sentinel-v3":
            verdict = "inconclusive"
            analysis["premiumUnavailable"] = True
            analysis["localAi"] = ai_picture.check([image])
        confidence = float(max(fused_fake, 1.0 - fused_fake)) if verdict != "inconclusive" else 0.45

        breakdown = []
        if analysis["engine"] != "sentinel-v3":
            breakdown.append({
                "model": analysis["engine"],
                "verdict": "fake" if analysis["premiumScore"] >= 50 else "real",
                "confidence": max(analysis["premiumScore"], 100 - analysis["premiumScore"]),
                "fakeScore": analysis["premiumScore"],
            })
        if vit_result:
            breakdown.append({
                "model": "sentinel-v3" if analysis["engine"] != "sentinel-v3" else "vision-ensemble",
                "verdict": "fake" if vit_fake >= 0.5 else "real",
                "confidence": round(max(vit_fake, 1 - vit_fake) * 100),
                "fakeScore": round(vit_fake * 100),
            })
        breakdown.append({
            "model": "fft-frequency",
            "verdict": "fake" if fft_fake >= 0.5 else "real",
            "confidence": round(max(fft_fake, 1 - fft_fake) * 100),
            "fakeScore": round(fft_fake * 100),
        })

        return jsonify({
            "predicted_label": verdict,
            "confidence": confidence,
            "fake_score": fused_fake,
            "real_score": 1 - fused_fake,
            "face_detected": vit_result.get("face_detected", False) if vit_result else False,
            "modelBreakdown": breakdown,
            "has_exif": exif_found,
            "analysis": analysis,
        })
    except Exception as e:
        print(f"Prediction error: {e}")
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@app.route("/predict-url", methods=["POST"])
def predict_url():
    try:
        if url_model is None:
            return jsonify({"error": "URL model not loaded"}), 503

        data = request.get_json()
        if not data or "url" not in data:
            return jsonify({"error": "missing 'url' field"}), 400

        url = data["url"].strip()
        if not url:
            return jsonify({"error": "url is empty"}), 400

        if not re.match(r'^https?://', url, re.I):
            url = 'http://' + url
        parsed = urlparse(url)
        hostname = (parsed.hostname or '').lower()

        TRUSTED_DOMAINS = [
            'google.com', 'github.com', 'microsoft.com', 'apple.com',
            'amazon.com', 'wikipedia.org', 'youtube.com', 'linkedin.com',
            'facebook.com', 'twitter.com', 'x.com', 'netflix.com',
            'instagram.com', 'whatsapp.com', 'paypal.com', 'stripe.com',
            'unicef.org', 'programiz.com', 'w3schools.com', 'geeksforgeeks.org',
            'stackoverflow.com', 'leetcode.com', 'hackerrank.com'
        ]

        is_trusted = any(hostname == td or hostname == 'www.' + td for td in TRUSTED_DOMAINS)
        SAFE_SUBDOMAINS = [
            'colab.research.google.com', 'mail.google.com', 'drive.google.com',
            'raw.githubusercontent.com'
        ]
        if hostname in SAFE_SUBDOMAINS:
            is_trusted = True
        # a trusted name proves nothing if the link is disguised or sends the visitor on to another site
        if is_trusted and forwards_elsewhere(url):
            is_trusted = False

        if is_trusted:
            return jsonify({
                "verdict": "legitimate",
                "confidence": 0.99,
                "phishing_probability": 0.01,
                "legitimate_probability": 0.99,
                "note": "Trusted domain whitelist"
            })

        found = site_exists(hostname)   # None = this laptop is offline, so it can't be known

        extracted = extract_url_features(url)
        feature_vector = [extracted.get(name, 0) for name in url_feature_names]
        X = np.array([feature_vector])

        phishing_prob = float(url_model.predict_proba(X)[0][1])
        legit_prob = float(url_model.predict_proba(X)[0][0])

        # sent with every answer so the page can explain the result
        why = {
            "model_probability": phishing_prob,
            "site_found": found,
            "clues": model_clues(url_model, url_feature_names, extracted, url, PHISH_HINTS) if phishing_prob >= 0.35 else [],
        }

        if found is False:
            return jsonify({
                **why,
                "verdict": "malicious",
                "confidence": 0.95,
                "phishing_probability": 0.95,
                "legitimate_probability": 0.05,
                "note": "Domain does not resolve (dead or fake domain)"
            })

        brands = ['unicef', 'paypal', 'google', 'microsoft', 'apple', 'amazon', 'w3schools']
        is_typo = any(
            b in hostname and b + '.com' not in hostname and b + '.org' not in hostname
            for b in brands
        )

        if is_typo or phishing_prob >= 0.90:
            return jsonify({
                **why,
                "brand_lookalike": is_typo,
                "verdict": "phishing",
                "confidence": max(phishing_prob, 0.85),
                "phishing_probability": max(phishing_prob, 0.85),
                "legitimate_probability": min(legit_prob, 0.15),
                "note": "ML detected phishing or brand impersonation"
            })

        if phishing_prob > 0.40:
            return jsonify({
                **why,
                "verdict": "suspicious",
                "confidence": phishing_prob,
                "phishing_probability": phishing_prob,
                "legitimate_probability": legit_prob,
                "note": "Model is unsure (borderline)"
            })

        return jsonify({
            **why,
            "verdict": "legitimate",
            "confidence": legit_prob,
            "phishing_probability": phishing_prob,
            "legitimate_probability": legit_prob,
        })

    except Exception as e:
        print(f"URL prediction error: {e}")
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@app.route("/predict-email", methods=["POST"])
def predict_email():
    try:
        data = request.get_json()
        text = data.get("text", "")
        if not text:
            return jsonify({"error": "No text provided"}), 400

        # who really sent it: from an uploaded email's hidden lines, or a pasted full original
        hidden = str(data.get("senderHeaders") or "")[:12000]
        original = sender_check.split_original(text)
        if original:
            try:
                hidden = sender_check.compact(original)
                text = eml_to_text(original.encode("utf-8", "replace")) or text   # judge the message, not its technical lines
            except Exception as e:
                print(f"ℹ️ pasted original could not be read as an email: {e}")
        try:
            sender = sender_check.check(hidden, text)
        except Exception as e:
            print(f"ℹ️ sender check skipped: {e}")
            sender = {"status": "none", "points": 0.0, "floor": 0.0}

        text_lower = text.lower()

        URGENCY_WORDS = [
            'urgent', 'immediate', 'suspend', 'verify', 'account locked',
            'action required', 'unauthorized', 'click here', 'login',
            'password', 'unusual activity', 'security alert'
        ]
        urgency_found = [w for w in URGENCY_WORDS if w in text_lower]

        GREETINGS = ['dear customer', 'dear user', 'valued customer']
        greeting_found = [g for g in GREETINGS if g in text_lower]
        BRANDS_EMAIL = ['amazon', 'paypal', 'apple', 'microsoft', 'google', 'netflix', 'bank', 'etisalat']
        brand_found = [b for b in BRANDS_EMAIL if b in text_lower]

        danger_exts = r'\b[\w-]+\.(exe|scr|js|vbs|bat|cmd|zip|rar|7z)\b'
        attachments = list(set(re.findall(danger_exts, text_lower)))

        urls = [clean_link(u) for u in re.findall(r'(https?://[^\s<>"]+|www\.[^\s<>"]+)', text)]
        malicious_links = []
        if url_model and urls:
            for url in urls:
                try:
                    if not re.match(r'^https?://', url, re.I):
                        url = 'http://' + url
                    if is_official(url):
                        continue   # really on the company's own site: the model only sees a long, odd link
                    judged = without_tracking(url)
                    extracted = extract_url_features(judged)
                    feature_vector = [extracted.get(name, 0) for name in url_feature_names]
                    prob = float(url_model.predict_proba(np.array([feature_vector]))[0][1])
                    if prob >= 0.4:
                        malicious_links.append({
                            "url": url,
                            "score": round(prob * 100),
                            "verdict": "malicious" if prob >= 0.7 else "suspicious",
                            "clues": model_clues(url_model, url_feature_names, extracted, judged, PHISH_HINTS)
                        })
                except Exception:
                    pass

        score = 0.0
        if urgency_found:
            score += min(len(urgency_found) * 0.15, 0.6)
        if greeting_found and brand_found:
            score += 0.3
        if attachments:
            score += min(len(attachments) * 0.25, 0.5)
        if malicious_links:
            score += max([l['score'] / 100 for l in malicious_links], default=0) * 0.5

        score = min(score, 1.0)
        score = sender_check.apply_to_score(score, sender)

        secondary = predict_secondary_email(text)
        score, ai_raised = apply_ai_to_email_score(score, secondary)

        if score >= 0.60:
            verdict = "malicious"
        elif score >= 0.35:
            verdict = "suspicious"
        else:
            verdict = "safe"

        return jsonify({
            "verdict": verdict,
            "confidence": float(max(score, 1 - score)),
            "details": {
                "riskScore": round(score * 100),
                "urgencyKeywords": urgency_found,
                "impersonationDetected": bool(greeting_found and brand_found),
                "brandTargeted": brand_found[0] if brand_found else None,
                "maliciousLinks": malicious_links,
                "urlsAnalyzed": len(urls),
                "attachments": attachments,
                "aiRaised": ai_raised,
                "sender": sender
            },
            "secondary": secondary
        })

    except Exception as e:
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@app.route("/predict-video", methods=["POST"])
def predict_video():
    tmp_video = None
    tmp_audio = None
    frames_dir = None

    try:
        if not image_models:
            return jsonify({"error": "Image models not loaded"}), 503

        if "file" in request.files:
            f = request.files["file"]
            tmp_video = tempfile.NamedTemporaryFile(delete=False, suffix=".mp4")
            f.save(tmp_video.name)
            tmp_video.close()
            video_path = tmp_video.name
        else:
            data = request.get_json(silent=True) or {}
            b64 = data.get("data")
            if not b64:
                return jsonify({"error": "missing video"}), 400
            if "," in b64:
                b64 = b64.split(",", 1)[1]
            raw = base64.b64decode(b64)
            tmp_video = tempfile.NamedTemporaryFile(delete=False, suffix=".mp4")
            tmp_video.write(raw)
            tmp_video.close()
            video_path = tmp_video.name

        # Phone videos often hold a small widescreen picture inside black bars: check only the picture.
        picture_crop = detect_picture_area(video_path)

        # Behaviour checks (face zoom + grid, twitching, flicker, lip-voice match) run alongside the detectors.
        behaviour_pool = ThreadPoolExecutor(max_workers=1)
        behaviour_future = behaviour_pool.submit(behaviour.analyze, video_path, picture_crop)
        behaviour_pool.shutdown(wait=False)

        # More moments for longer videos (about one every 2.5 s, 20 to 48), so short fake scenes aren't skipped.
        try:
            _dur = float(ffmpeg.probe(video_path)["format"]["duration"])
        except Exception:
            _dur = 0.0
        num_samples = int(np.clip(round(_dur / 2.5), VIDEO_FRAMES_MIN, VIDEO_FRAMES_MAX))
        frames_dir, frame_paths = extract_frames_png(video_path, num_frames=num_samples, crop=picture_crop)
        if not frame_paths:
            return jsonify({"error": "Could not extract frames"}), 400

        def _frame_index(path, fallback):
            try:
                return int(os.path.splitext(os.path.basename(path))[0].split("_")[-1])
            except ValueError:
                return fallback

        # Find faces in each frame.
        prepared = []
        for fp in frame_paths:
            try:
                img = Image.open(fp).convert("RGB")
                cropped, face_found = detect_video_face_crop(img, padding=0.35)
                prepared.append((fp, cropped if face_found else img, face_found))
            except Exception as e:
                print(f"⚠️ Skipping frame {fp}: {e}")

        # Our own model (free, local) scores every frame first, so the paid checks can go where it matters.
        batch_scores = score_pil_batch([t for _, t, _ in prepared]) if prepared else []

        # Sightengine checks are network calls: start them now so they run while
        # the audio check is busy. Only frames with a face are
        # sent, and results are remembered per file (SHA-256), so scanning the same
        # video again costs no operations.
        se_chosen, se_futures, se_cached, se_cache_key = [], [], None, None
        se_focus = []   # frames sent because our own model found them suspicious
        if PREMIUM_ENABLED and prepared:
            video_sha = file_sha256(video_path)
            se_cache_key = f"video:{video_sha}:{SIGHTENGINE_VIDEO_FRAMES}:{SIGHTENGINE_VIDEO_MODELS}:v3:{num_samples}:{picture_crop}"
            se_cached = se_cache_get(se_cache_key)
            # Only Sightengine results are kept per video. (Older Reality Defender results
            # were made from whole frames; those are ignored so the video is re-checked.)
            if se_cached and any(v.get("provider", "sightengine") != "sightengine" for v in se_cached.values()):
                se_cached = None
            face_idx = [i for i, (_, _, ff) in enumerate(prepared) if ff]
            pool_idx = face_idx if len(face_idx) >= 3 else list(range(len(prepared)))
            areas = [im.size[0] * im.size[1] if ff else 0 for _, im, ff in prepared]
            picks, focus = video_rules.pick_frames(pool_idx, [float(s) for s, _ in batch_scores], areas,
                                                   SIGHTENGINE_VIDEO_FRAMES)
            se_focus = [_frame_index(prepared[i][0], i) for i in focus]
            # Frames that already have a saved score are not sent again.
            se_cached = se_cached or {}
            se_chosen = [(idx, prepared[i][0]) for i in picks
                         for idx in [_frame_index(prepared[i][0], i)] if str(idx) not in se_cached]

            if se_chosen:
                def _check_path(idx, path):
                    try:
                        with Image.open(path) as im:
                            frame = im.convert("RGB")
                        rd_img, rd_face = face_crop_for_premium(frame) if REALITY_DEFENDER_ENABLED else (None, False)
                        res = premium_check(
                            frame, SIGHTENGINE_VIDEO_MODELS,
                            rd_img=rd_img,
                            rd_cache_key=f"rdface:{video_sha}:{idx}:{int(rd_face)}",
                        )
                        if res.get("provider") == "realitydefender":
                            res["faceCrop"] = rd_face
                        return res
                    except Exception as fe:
                        return {"error": str(fe)}

                se_pool = ThreadPoolExecutor(max_workers=3)
                se_futures = [se_pool.submit(_check_path, idx, path) for idx, path in se_chosen]
                se_pool.shutdown(wait=False)

        try:
            video_duration = float(ffmpeg.probe(video_path)["format"]["duration"])
        except Exception:
            video_duration = 0.0

        # Extract 16kHz mono audio track if present
        audio_fake_score = None
        audio_breakdown = []
        voice_check = {"status": "noAudio"}
        try:
            tmp_audio = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
            tmp_audio.close()
            (
                ffmpeg
                .input(video_path, t=VIDEO_AUDIO_MAX_SECONDS)
                .output(tmp_audio.name, ac=1, ar=16000, vn=None)
                .overwrite_output()
                .run(quiet=True)
            )
            if os.path.exists(tmp_audio.name) and os.path.getsize(tmp_audio.name) > 2000:
                audio_fake_score, audio_breakdown, voice_check = check_video_voice(tmp_audio.name)
        except Exception as ae:
            print(f"ℹ️ No usable audio track in video: {ae}")

        per_model_face = {name: [] for _, _, name, _ in image_models}
        per_model_all = {name: [] for _, _, name, _ in image_models}
        face_frame_scores = []
        all_frame_scores = []
        fft_scores = []
        faces_detected = 0
        flagged_frames = 0
        frame_flag_threshold = 0.50

        frame_records = []   # [{"index", "t", "path", "sentinel"}] for the timeline graph

        for (fp, target, face_found), (frame_fake, per_model) in zip(prepared, batch_scores):
            try:
                all_frame_scores.append(frame_fake)
                f_idx = _frame_index(fp, len(frame_records))
                frame_records.append({
                    "index": f_idx,
                    "t": round(video_duration * (f_idx + 0.5) / num_samples, 2) if video_duration else f_idx,
                    "path": fp,
                    "sentinel": float(frame_fake),
                })

                for m_name, m_score in per_model.items():
                    per_model_all[m_name].append(m_score)
                    if face_found:
                        per_model_face[m_name].append(m_score)

                if face_found:
                    faces_detected += 1
                    face_frame_scores.append(frame_fake)

                if frame_fake >= frame_flag_threshold:
                    flagged_frames += 1

                fft_scores.append(frequency_artifact_score(target))
            except Exception as e:
                print(f"⚠️ Skipping frame {fp}: {e}")

        if not all_frame_scores:
            return jsonify({"error": "No frames could be analyzed"}), 500

        total_analyzed = len(all_frame_scores)
        face_ratio = faces_detected / total_analyzed
        use_face_only = faces_detected >= 3 and face_ratio >= 0.15

        active_scores = np.array(
            face_frame_scores if use_face_only else all_frame_scores,
            dtype=np.float32,
        )

        # V2 Temporal Logic
        mean_s = float(np.mean(active_scores))
        median_s = float(np.median(active_scores))
        max_s = float(np.max(active_scores))
        var_s = float(np.var(active_scores))
        fake_ratio = float(np.sum(active_scores >= 0.50)) / len(active_scores)

        # V3: average fake score across the frames, exactly how the model was tested
        fused_fake = mean_s
        visual_score = mean_s

        # V4: Sightengine on ~10 full frames (video_rules.pick_frames chooses them). A video is judged by its
        # most suspicious moments (mean of the top 30% of frames), because face swaps
        # are often only detectable while the face is clearly visible.
        timeline = [{"t": r["t"], "sentinel": round(r["sentinel"] * 100)} for r in frame_records]
        video_analysis = {"engine": "sentinel-v3", "sentinelScore": round(mean_s * 100), "duration": round(video_duration, 2)}
        moments, look_failed = [], False
        if (se_futures or se_cached) and frame_records:
            new_results = [f.result() for f in se_futures]
            se_futures = []
            chosen = [{"index": int(k)} for k in se_cached] + [{"index": idx} for idx, _ in se_chosen]
            se_results = list(se_cached.values()) + new_results
            ok = [(rec, res) for rec, res in zip(chosen, se_results) if "error" not in res]
            by_se = [(rec, res) for rec, res in ok if res.get("provider", "sightengine") == "sightengine"]
            if by_se and new_results:   # save what Sightengine did answer, so only the missing ones are sent next time
                se_cache_put(se_cache_key, {str(rec["index"]): res for rec, res in by_se})
            if len(by_se) > len(ok) - len(by_se):
                ok = by_se              # the backup detector is unreliable on video frames: don't mix it in
            if len(by_se) < len(chosen):
                video_analysis["missedChecks"] = len(chosen) - len(by_se)
            if ok and len(ok) >= max(1, len(chosen) // 2):
                frame_se = np.array([max(res["deepfake"], res["aiGenerated"]) for _, res in ok], dtype=np.float32)
                top_k = max(1, int(round(len(frame_se) * 0.3)))
                premium_score = float(np.mean(np.sort(frame_se)[-top_k:]))
                visual_score = SIGHTENGINE_WEIGHT * premium_score + (1 - SIGHTENGINE_WEIGHT) * mean_s
                fused_fake = visual_score

                by_index = {rec["index"]: res for rec, res in ok}
                for point, rec in zip(timeline, frame_records):
                    res = by_index.get(rec["index"])
                    if res:
                        point["score"] = round(max(res["deepfake"], res["aiGenerated"]) * 100)
                        point["deepfake"] = round(res["deepfake"] * 100)
                        point["aiGenerated"] = round(res["aiGenerated"] * 100)

                providers = [res.get("provider", "sightengine") for _, res in ok]
                provider = max(set(providers), key=providers.count)
                gen_max = {}
                for _, res in ok:
                    for k, v in res["generators"].items():
                        gen_max[k] = max(gen_max.get(k, 0.0), v)
                video_analysis.update({
                    "engine": provider,
                    "premiumName": PREMIUM_NAMES.get(provider, provider),
                    "premiumScore": round(premium_score * 100),
                    "weights": {"premium": SIGHTENGINE_WEIGHT, "sentinel": round(1 - SIGHTENGINE_WEIGHT, 2)},
                    "deepfake": round(max(res["deepfake"] for _, res in ok) * 100),
                    "aiGenerated": round(max(res["aiGenerated"] for _, res in ok) * 100),
                    "generators": generator_list(gen_max),
                    "framesChecked": len(ok),
                    "focusMoments": len([1 for rec, _ in ok if rec["index"] in se_focus]),
                    "framesFlagged": int(np.sum(frame_se >= 0.5)),
                    "aiChecked": provider == "sightengine" and "genai" in SIGHTENGINE_VIDEO_MODELS,
                    "fromCache": not se_chosen or all(res.get("fromCache") for _, res in ok),
                    "faceCrops": sum(1 for _, res in ok if res.get("faceCrop")),
                })
                print(f"   • {provider}: {len(ok)} frames, top-{top_k} mean={premium_score:.3f}, max={float(frame_se.max()):.3f} -> combined={visual_score:.3f}")

                # Mixed videos (real footage cut with an AI-made person) are judged by their worst stretch.
                # A suspicious moment that nothing confirms gets a second look: extra frames right around it,
                # because AI clips in edited videos can be shorter than the gap between two checked moments.
                t_of = {r["index"]: r["t"] for r in frame_records}
                worst = lambda res: max(res["deepfake"], res["aiGenerated"])
                moments = [{"t": t_of[rec["index"]], "s": worst(res)} for rec, res in ok if rec["index"] in t_of]
                look_times = video_rules.second_look_times(moments, video_duration) if provider == "sightengine" else []
                if look_times:
                    look_key = f"{se_cache_key}:look:{','.join(map(str, look_times))}"
                    looks = se_cache_get(look_key)
                    if looks is None:
                        def _look(t):
                            path = os.path.join(frames_dir, f"look_{t}.png")
                            try:
                                (ffmpeg.input(video_path, ss=t)
                                 .output(path, **({"vf": f"crop={picture_crop}"} if picture_crop else {}),
                                         **{"frames:v": 1, "pix_fmt": "rgb24", "update": 1})
                                 .overwrite_output().run(quiet=True))
                                with Image.open(path) as im:
                                    return {"t": t, **sightengine_check(im.convert("RGB"), models=SIGHTENGINE_VIDEO_MODELS)}
                            except Exception as le:
                                return {"t": t, "error": str(le)}
                        with ThreadPoolExecutor(max_workers=3) as look_pool:
                            looks = list(look_pool.map(_look, look_times))
                        if not any("error" in x for x in looks):
                            se_cache_put(look_key, looks)
                    look_errs = [x["error"] for x in looks if "error" in x]
                    looks = [x for x in looks if "error" not in x]
                    if look_errs:
                        video_analysis["lookError"] = look_errs[0]
                        look_failed = not looks
                        print(f"   ⚠️ second look: {len(look_errs)} of {len(look_times)} checks failed: {look_errs[0]}")
                    moments += [{"t": x["t"], "s": worst(x), "extra": True} for x in looks]
                    timeline += [{"t": x["t"], "score": round(worst(x) * 100), "deepfake": round(x["deepfake"] * 100),
                                  "aiGenerated": round(x["aiGenerated"] * 100)} for x in looks]
                    timeline.sort(key=lambda p: p["t"])
                    video_analysis["secondLook"] = len(looks)
                    video_analysis["framesChecked"] += len(looks)
                    video_analysis["framesFlagged"] += sum(worst(x) >= 0.5 for x in looks)
                    for k in ("deepfake", "aiGenerated"):
                        video_analysis[k] = max([video_analysis[k]] + [round(x[k] * 100) for x in looks])
                    print(f"   • second look at {look_times}: {[round(worst(x), 2) for x in looks]}")

                stretch = video_rules.best_run(moments)
                if stretch:
                    part_score = float(np.mean([m["s"] for m in stretch]))
                    video_analysis["partFake"] = {
                        "from": stretch[0]["t"],
                        "to": stretch[-1]["t"],
                        "moments": len(stretch),
                        "score": round(part_score * 100),
                    }
                    if part_score > visual_score:
                        visual_score = fused_fake = part_score
                    print(f"   • part of the video looks manipulated: {len(stretch)} moments in a row, mean={part_score:.3f}")
                # Edited videos: several separate suspicious spots (only Sightengine is reliable enough for this).
                spots = video_rules.separate_hits(moments) if provider == "sightengine" and not stretch else []
                if spots:
                    video_analysis["spots"] = [{"t": m["t"], "score": round(m["s"] * 100)} for m in spots]
                    visual_score = fused_fake = max(visual_score, float(np.mean([m["s"] for m in spots])))
                    print(f"   • {len(spots)} separate moments look manipulated: {video_analysis['spots']}")
            else:
                errs = [res["error"] for res in se_results if "error" in res]
                video_analysis["fallbackReason"] = errs[0] if errs else "Premium detector returned no results"
                print(f"   ℹ️ {video_analysis['fallbackReason']} -> using sentinel-v3")
        elif not PREMIUM_ENABLED:
            video_analysis["fallbackReason"] = "No premium detector keys set"
        video_analysis["timeline"] = timeline

        # Face behaviour: its score is counted, but it can only raise the overall score (by up to
        # BEHAVIOUR_WEIGHT x its score), because a normal-looking face doesn't prove a video is real.
        try:
            behaviour_result = behaviour_future.result(timeout=BEHAVIOUR_TIMEOUT)
        except Exception as be:
            print(f"ℹ️ Behaviour checks skipped: {be}")
            behaviour_result = {"error": "Behaviour checks could not run on this video."}
        behaviour_result.pop("raw", None)
        b_score = behaviour_result.get("score")
        if isinstance(b_score, (int, float)):
            video_analysis["behaviourScore"] = int(b_score)
            video_analysis.setdefault("weights", {})["behaviour"] = BEHAVIOUR_WEIGHT
            boosted = (1 - BEHAVIOUR_WEIGHT) * visual_score + BEHAVIOUR_WEIGHT * (b_score / 100.0)
            if boosted > visual_score:
                print(f"   • face behaviour {b_score}% raises the score {visual_score:.3f} -> {boosted:.3f}")
                visual_score = fused_fake = boosted

        verdict = ("fake" if visual_score >= VIDEO_FAKE_THRESHOLD + UNCERTAIN_BAND
                   else "real" if visual_score <= VIDEO_FAKE_THRESHOLD - UNCERTAIN_BAND else "inconclusive")
        if video_analysis.get("partFake") or video_analysis.get("spots"):
            verdict = "fake"
        elif verdict == "real":
            # "No manipulation" only when every check is calm; otherwise say which one isn't.
            warn = video_rules.warnings(moments, b_score / 100.0 if isinstance(b_score, (int, float)) else None,
                                        mean_s, look_failed)
            if warn:
                verdict = "inconclusive"
                video_analysis["warnings"] = warn
                print(f"   • not calling it real: {warn}")
        # An AI-sounding voice: never "no manipulation", but not proof that the picture is fake either.
        if voice_check:
            video_analysis["voice"] = voice_check
            if voice_check["status"] == "fake" and verdict != "fake":
                verdict = "inconclusive"
                video_analysis.setdefault("warnings", []).append(
                    {"code": "voice", "t": voice_check["peak"], "score": voice_check["peakScore"]})
        if picture_crop:
            video_analysis["pictureCrop"] = picture_crop
        if REQUIRE_PREMIUM_FOR_VERDICT and video_analysis["engine"] == "sentinel-v3":
            verdict = "inconclusive"
            video_analysis["premiumUnavailable"] = True
        # Reality Defender's free plan only has a photo model. On video frames it was
        # wrong in both directions in testing (real selfie -> 97% fake, AI stage video
        # -> 15%), so for videos its score is shown but it does not decide the verdict.
        if VIDEO_VERDICT_NEEDS_SIGHTENGINE and video_analysis["engine"] == "realitydefender":
            verdict = "inconclusive"
            video_analysis["premiumUnavailable"] = True
            video_analysis["videoCheckLimited"] = True
            se_errs = [res.get("primaryError") for res in se_results if res.get("primaryError")]
            if se_errs:
                video_analysis["sightengineError"] = se_errs[0]
                video_analysis["sightengineLimit"] = ("(32)" in se_errs[0]) or ("limit" in se_errs[0].lower())

        if video_analysis.get("premiumUnavailable") and frame_records:
            n_pick = min(ai_picture.VIDEO_FRAMES, len(frame_records))
            chosen = [frame_records[int((i + 0.5) * len(frame_records) / n_pick)]["path"] for i in range(n_pick)]
            video_analysis["localAi"] = ai_picture.check([Image.open(p) for p in chosen], video=True)
            if (video_analysis["localAi"] or {}).get("sure"):
                verdict = "fake"   # every frame looks AI-made: clear enough to say so (see ai_picture.py)
                print(f"   • backup AI-picture model: all frames look AI-made, lowest {video_analysis['localAi']['lowest']}%")

        if audio_fake_score is not None:
            fused_fake = float(np.clip((fused_fake * 0.8) + (audio_fake_score * 0.2), 0.0, 1.0))
            print(f"   • {'audio-track-ensemble':36s} | score={audio_fake_score:.3f}")
        else:
            fused_fake = float(np.clip(fused_fake, 0.0, 1.0))
        if (video_analysis.get("localAi") or {}).get("sure"):
            visual_score = fused_fake = video_analysis["localAi"]["score"] / 100.0   # the score that decided it

        confidence = float(max(fused_fake, 1.0 - fused_fake)) if verdict != "inconclusive" else 0.45
        if verdict == "real" and confidence < 0.55: confidence = 0.55
        if verdict == "fake" and confidence < 0.55: confidence = 0.55

        print(f"   => visual={fused_fake:.3f}, median={median_s:.3f}, var={var_s:.3f}, faces={faces_detected}/{total_analyzed}\n")

        video_breakdown = []
        video_analysis["visualScore"] = round(visual_score * 100)
        if audio_fake_score is not None:
            video_analysis["audioScore"] = round(audio_fake_score * 100)
        if video_analysis["engine"] != "sentinel-v3":
            video_breakdown.append({
                "model": video_analysis["engine"],
                "fakeScore": video_analysis["premiumScore"],
                "confidence": max(video_analysis["premiumScore"], 100 - video_analysis["premiumScore"]),
                "verdict": "fake" if video_analysis["premiumScore"] >= 50 else "real",
            })
        print("\n📊 Video Per-Model Breakdown:")
        for _, _, _name, _weight in image_models:
            m_list = (
                per_model_face[_name]
                if use_face_only and per_model_face[_name]
                else per_model_all[_name]
            )
            if not m_list:
                continue
            m_arr = np.array(m_list, dtype=np.float32)
            m_top_k = float(np.mean(m_arr))
            m_mean = float(np.mean(m_arr))
            m_median = float(np.median(m_arr))
            m_score = (m_median * 0.35) + (m_mean * 0.40) + (m_top_k * 0.25)
            print(f"   • {_name:36s} | mean={m_mean:.3f} | median={m_median:.3f} | combined={m_score:.3f}")
            video_breakdown.append({
                "model": _name,
                "fakeScore": round(m_score * 100),
                "confidence": round(max(m_score, 1.0 - m_score) * 100),
                "verdict": "fake" if m_score >= 0.50 else "real",
                "median": round(m_median * 100),
                "mean": round(m_mean * 100),
            })

        if (video_analysis.get("localAi") or {}).get("sure"):
            video_breakdown.insert(0, {"model": "ai-picture-model", "fakeScore": video_analysis["localAi"]["score"],
                                       "confidence": video_analysis["localAi"]["score"], "verdict": "fake"})

        avg_fft = float(np.mean(fft_scores)) if fft_scores else 0.0

        modality_report = [
            {
                "key": "videoFaceEnsemble",
                "score": round(fused_fake * 100),
                "weight": 0.8 if audio_fake_score is not None else 1.0,
                "status": "used",
            },
        ]
        if audio_fake_score is not None:
            modality_report.append({
                "key": "audioTrackEnsemble",
                "score": round(audio_fake_score * 100),
                "weight": 0.2,
                "status": "used",
            })
        modality_report.append({
            "key": "fftDiagnostic",
            "score": round(avg_fft * 100),
            "weight": 0.0,
            "status": "diagnostic_only",
        })

        return jsonify({
            "verdict": verdict,
            "confidence": confidence,
            "fakeScore": fused_fake,
            "details": {
                "behaviour": behaviour_result,
                "framesAnalyzed": total_analyzed,
                "fakeFrames": flagged_frames,
                "facesDetected": faces_detected,
                "faceDetectionRatio": round(face_ratio * 100),
                "avgFakeScore": round(mean_s * 100),
                "medianFakeScore": round(median_s * 100),
                "topKFakeScore": round(float(np.mean(np.sort(active_scores)[-max(1, int(np.ceil(len(active_scores) * 0.25))):])) * 100),
                "peakFakeScore": round(max_s * 100),
                "fakeRatio": round(fake_ratio * 100),
                "variance": round(var_s * 100),
                "fusedFakeScore": round(fused_fake * 100),
                "fftDiagnosticScore": round(avg_fft * 100),
                "videoModelBreakdown": video_breakdown,
                "audioModelBreakdown": audio_breakdown,
                "modalityReport": modality_report,
                "analysis": video_analysis,
            },
        })

    except Exception as e:
        print(f"Video error: {e}")
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
    finally:
        bf = locals().get("behaviour_future")
        if bf is not None:
            try:
                bf.result(timeout=BEHAVIOUR_TIMEOUT)
            except Exception:
                pass
        for fut in locals().get("se_futures", []) or []:
            try:
                fut.result(timeout=60)
            except Exception:
                pass
        if tmp_video and os.path.exists(tmp_video.name):
            try:
                os.unlink(tmp_video.name)
            except OSError:
                pass
        if tmp_audio and os.path.exists(tmp_audio.name):
            try:
                os.unlink(tmp_audio.name)
            except OSError:
                pass
        if frames_dir and os.path.isdir(frames_dir):
            try:
                shutil.rmtree(frames_dir)
            except OSError:
                pass


@app.route("/predict-audio", methods=["POST"])
def predict_audio():
    tmp_audio = None
    try:
        if not any(audio_models.values()):
            return jsonify({"error": "No audio models loaded"}), 503

        if "file" in request.files:
            f = request.files["file"]
            tmp_audio = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
            f.save(tmp_audio.name)
            tmp_audio.close()
            audio_path = tmp_audio.name
        else:
            data = request.get_json(silent=True) or {}
            b64 = data.get("data")
            if not b64:
                return jsonify({"error": "missing audio"}), 400
            if "," in b64:
                b64 = b64.split(",", 1)[1]
            raw = base64.b64decode(b64)
            tmp_audio = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
            tmp_audio.write(raw)
            tmp_audio.close()
            audio_path = tmp_audio.name

        audio16 = load_audio_16k(audio_path)
        if audio16 is None:
            return jsonify({"error": "Could not read this audio file. Please upload a WAV, MP3 or OGG file."}), 400
        fused, breakdown, timeline = score_audio(audio16)
        if fused is None:
            return jsonify({"error": "No audio model produced a result (the clip may be too short)"}), 500

        if fused >= 0.55:
            verdict = "fake"
        elif fused <= 0.35:
            verdict = "real"
        else:
            verdict = "inconclusive"

        return jsonify({
            "verdict": verdict,
            "confidence": float(max(fused, 1 - fused)),
            "fakeScore": float(fused),
            "details": {
                "audioModelBreakdown": breakdown,
                "timeline": timeline,
                "duration": round(len(audio16) / AUDIO_SR, 2),
            },
        })
    except Exception as e:
        print(f"Audio error: {e}")
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
    finally:
        if tmp_audio and os.path.exists(tmp_audio.name):
            try:
                os.unlink(tmp_audio.name)
            except OSError:
                pass


# ============================================================
#  MAIN
# ============================================================
if __name__ == "__main__":
    print("\n" + "=" * 60)
    print("  🚀 SENTINEL MODEL SERVER READY (V2)")
    print("=" * 60)
    print(f"  Image models    : {[n for _, _, n, _ in image_models]}")
    print(f"  Face crop       : {face_finder.NAME or '⚠️'}")
    print(f"  RF URL model    : {'✅' if url_model else '❌'}")
    print(f"  Audio models    : {[k for k, v in audio_models.items() if v]}")
    print(f"  Listening on    : http://127.0.0.1:5001")
    print("=" * 60 + "\n")
    app.run(host=os.environ.get("SENTINEL_HOST", "0.0.0.0"), port=5001, debug=False, threaded=True)