"""
Sentinel AI — Step 1: honest evaluation of the image/video deepfake models.

What it does
------------
VIDEO mode (default)
  1. Takes labelled videos from  training_videos/real  and  training_videos/fake
  2. Samples frames from each video and crops the face (same way app.py does)
  3. Scores every frame with each image model
  4. Reports accuracy PER VIDEO (one verdict per video, like the real website)
     and per frame, plus how the current server's video logic would have voted.

IMAGE mode (--mode image)
  1. Takes labelled images from  training_images/real  and  training_images/fake
  2. Crops the face exactly like the server's /predict route
  3. Scores each image with each model, then applies the server's image logic
     (vision ensemble 85% + FFT 15%, fake >= 60%, real <= 40%, else inconclusive)

Face crops are saved to  training/face_crops/  (re-used for training in Step 2).
Nothing in app.py, the backend or the database is touched.

Usage (from the model-server folder)
------------------------------------
  python training/evaluate_models.py                       # videos
  python training/evaluate_models.py --mode image          # images
  python training/evaluate_models.py --mode image --limit 200
  python training/evaluate_models.py --real D:/my/real --fake D:/my/fake

Results
-------
  training/results/evaluation_report.md / per_video.csv            (videos)
  training/results/evaluation_report_images.md / per_image.csv     (images)
"""
import argparse
import csv
import datetime as dt
import json
import os
import sys
import time

import cv2
import numpy as np
import torch
from PIL import Image
from sklearn.metrics import roc_auc_score
from transformers import AutoImageProcessor, AutoModelForImageClassification

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL_SERVER = os.path.dirname(HERE)
PROJECT = os.path.dirname(MODEL_SERVER)
CROPS_DIR = os.path.join(HERE, "face_crops")
RESULTS_DIR = os.path.join(HERE, "results")
CACHE_DIR = os.path.join(RESULTS_DIR, "cache")

VIDEO_EXT = (".mp4", ".mov", ".avi", ".webm", ".mkv", ".m4v")
IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp", ".bmp")

# The models and weights the server uses today (ENSEMBLE_PATHS in app.py),
# plus your own fine-tuned model so you can see how it compares.
MODELS = [
    ("prithivMLmods/Deep-Fake-Detector-v2-Model", 0.40),
    ("dima806/deepfake_vs_real_image_detection", 0.30),
    ("Wvolf/ViT_Deepfake_Detection", 0.30),
    ("afsanakaladi/sentinel-deepfake-vit-v2", 0.0),  # 0 = evaluated, not part of the server ensemble
]

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# ------------------------------------------------------------------
#  Face detection — mirrors detect_video_face_crop() in app.py
# ------------------------------------------------------------------
_cascade_path = os.path.join(MODEL_SERVER, "haarcascade_frontalface_default.xml")
if not os.path.exists(_cascade_path):
    _cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
FACE_CASCADE = cv2.CascadeClassifier(_cascade_path)


def crop_face(pil_img, padding=0.35):
    """Returns (image, face_found). Same parameters as the server's video path."""
    arr = np.array(pil_img.convert("RGB"))
    gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
    h, w = arr.shape[:2]
    faces = FACE_CASCADE.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(50, 50))
    if len(faces) == 0:
        faces = FACE_CASCADE.detectMultiScale(gray, scaleFactor=1.05, minNeighbors=3, minSize=(36, 36))
    if len(faces) == 0:
        return pil_img, False
    x, y, bw, bh = max(faces, key=lambda f: f[2] * f[3])
    if (bw * bh) / (w * h) > 0.45:
        return pil_img, True
    pw, ph = int(bw * padding), int(bh * padding)
    x1, y1, x2, y2 = max(0, x - pw), max(0, y - ph), min(w, x + bw + pw), min(h, y + bh + ph)
    if x2 - x1 < 40 or y2 - y1 < 40:
        return pil_img, False
    return pil_img.crop((x1, y1, x2, y2)), True


def crop_face_image(pil_img, padding=0.35):
    """Mirrors crop_to_face() in app.py (used by the /predict image route)."""
    arr = np.array(pil_img.convert("RGB"))
    gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
    faces = FACE_CASCADE.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(60, 60))
    if len(faces) == 0:
        return pil_img, False
    x, y, bw, bh = max(faces, key=lambda f: f[2] * f[3])
    h, w = arr.shape[:2]
    if (bw * bh) / (w * h) > 0.35:
        return pil_img, True
    pw, ph = int(bw * padding), int(bh * padding)
    x1, y1, x2, y2 = max(0, x - pw), max(0, y - ph), min(w, x + bw + pw), min(h, y + bh + ph)
    if x2 - x1 < 60 or y2 - y1 < 60:
        return pil_img, False
    return pil_img.crop((x1, y1, x2, y2)), True


def frequency_artifact_score(pil_image):
    """Copied from app.py: high-frequency FFT energy, 0..1."""
    gray = np.array(pil_image.convert("L").resize((256, 256)), dtype=np.float32)
    magnitude = np.log(np.abs(np.fft.fftshift(np.fft.fft2(gray))) + 1e-8)
    h, w = magnitude.shape
    Y, X = np.ogrid[:h, :w]
    dist = np.sqrt((Y - h // 2) ** 2 + (X - w // 2) ** 2)
    return float(np.clip((magnitude[dist > 100].mean() - 5.5) / 2.0, 0.0, 1.0))


def sample_frames(video_path, n):
    """Evenly spaced frames across the video (same idea as extract_frames_png in app.py)."""
    cap = cv2.VideoCapture(video_path)
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 0
    frames = []
    if total <= 0:
        cap.release()
        return frames
    for i in range(n):
        idx = int(total * (i + 0.5) / n)
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, frame = cap.read()
        if ok and frame is not None:
            frames.append(Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)))
    cap.release()
    return frames


def extract_dataset(real_dir, fake_dir, n_frames):
    """
    Builds the list of samples: one entry per frame with its video name and label.
    Face crops are saved to face_crops/<label>/<video>__<i>.jpg for Step 2.
    """
    samples = []
    for label, folder in (("real", real_dir), ("fake", fake_dir)):
        if not os.path.isdir(folder):
            sys.exit(f"Folder not found: {folder}\nCreate it and put {label} videos inside.")
        videos = sorted(f for f in os.listdir(folder) if f.lower().endswith(VIDEO_EXT))
        if not videos:
            sys.exit(f"No videos found in {folder} (supported: {', '.join(VIDEO_EXT)})")
        out_dir = os.path.join(CROPS_DIR, label)
        os.makedirs(out_dir, exist_ok=True)
        for v in videos:
            stem = os.path.splitext(v)[0]
            existing = sorted(f for f in os.listdir(out_dir) if f.startswith(stem + "__"))
            if len(existing) >= n_frames:  # already extracted earlier
                for f in existing[:n_frames]:
                    samples.append({"video": f"{label}/{v}", "label": int(label == "fake"),
                                    "path": os.path.join(out_dir, f), "face": "__noface" not in f})
                continue
            frames = sample_frames(os.path.join(folder, v), n_frames)
            if not frames:
                print(f"  ⚠️ could not read {v}, skipped")
                continue
            faces = 0
            for i, fr in enumerate(frames):
                crop, found = crop_face(fr)
                faces += found
                name = f"{stem}__{i:03d}{'' if found else '__noface'}.jpg"
                path = os.path.join(out_dir, name)
                crop.convert("RGB").save(path, quality=95)
                samples.append({"video": f"{label}/{v}", "label": int(label == "fake"), "path": path, "face": found})
            print(f"  {label:4s} {v:40s} {len(frames)} frames, faces found in {faces}")
    return samples


def extract_images(real_dir, fake_dir, limit):
    """
    One sample per image. The server analyses the face crop, but FFT runs on the
    ORIGINAL image, so both are kept. Crops go to face_crops/images/<label>/.
    """
    import random
    samples = []
    for label, folder in (("real", real_dir), ("fake", fake_dir)):
        if not os.path.isdir(folder):
            sys.exit(f"Folder not found: {folder}\nCreate it and put {label} images inside.")
        files = sorted(f for f in os.listdir(folder) if f.lower().endswith(IMAGE_EXT))
        if not files:
            sys.exit(f"No images found in {folder} (supported: {', '.join(IMAGE_EXT)})")
        if limit and len(files) > limit:
            random.Random(42).shuffle(files)
            files = sorted(files[:limit])
        out_dir = os.path.join(CROPS_DIR, "images", label)
        os.makedirs(out_dir, exist_ok=True)
        faces = 0
        for f in files:
            src = os.path.join(folder, f)
            try:
                img = Image.open(src).convert("RGB")
            except Exception as e:
                print(f"  ⚠️ could not read {f}: {e}")
                continue
            crop, found = crop_face_image(img)
            faces += found
            dst = os.path.join(out_dir, os.path.splitext(f)[0] + ".jpg")
            if not os.path.exists(dst):
                crop.convert("RGB").save(dst, quality=95)
            samples.append({"video": f"{label}/{f}", "label": int(label == "fake"), "path": dst,
                            "original": src, "face": found})
        print(f"  {label:4s} {len(files)} images, face found in {faces}")
    return samples


# ------------------------------------------------------------------
#  Model scoring
# ------------------------------------------------------------------
FAKE_WORDS = ("fake", "deepfake", "spoof", "synthetic", "artificial", "manipulated")
REAL_WORDS = ("real", "human", "authentic", "legitimate", "bonafide")


def fake_index(model):
    """Which output column means FAKE, read from the model's own label names."""
    fake_idx = real_idx = None
    for idx, lbl in model.config.id2label.items():
        l = str(lbl).lower()
        if any(k in l for k in FAKE_WORDS):
            fake_idx = int(idx)
        elif any(k in l for k in REAL_WORDS):
            real_idx = int(idx)
    return fake_idx, real_idx


def score_model(model_id, samples):
    """Fake probability for every sample. Cached, so re-runs are fast."""
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache_file = os.path.join(CACHE_DIR, model_id.replace("/", "__") + ".json")
    cache = json.load(open(cache_file)) if os.path.exists(cache_file) else {}
    todo = [s for s in samples if s["path"] not in cache]
    if todo:
        print(f"  ▶ {model_id}: scoring {len(todo)} frames ...", flush=True)
        t0 = time.time()
        proc = AutoImageProcessor.from_pretrained(model_id)
        model = AutoModelForImageClassification.from_pretrained(model_id).to(DEVICE).eval()
        fi, ri = fake_index(model)
        print(f"    labels {model.config.id2label} -> reading column {fi if fi is not None else f'1 - {ri}'} as FAKE")
        for s in todo:
            img = Image.open(s["path"]).convert("RGB")
            inputs = proc(images=img, return_tensors="pt").to(DEVICE)
            with torch.no_grad():
                probs = torch.softmax(model(**inputs).logits, dim=-1)[0]
            if fi is not None:
                p = float(probs[fi])
            elif ri is not None:
                p = 1.0 - float(probs[ri])
            else:
                p = float(probs[1]) if len(probs) > 1 else float(probs[0])
            cache[s["path"]] = p
        with open(cache_file, "w") as f:
            json.dump(cache, f)
        del model
        print(f"    done in {time.time() - t0:.0f}s")
    return np.array([cache[s["path"]] for s in samples])


# ------------------------------------------------------------------
#  Current server video verdict (copied from predict_video in app.py)
# ------------------------------------------------------------------
def server_video_verdict(frame_scores):
    s = np.asarray(frame_scores, dtype=float)
    mean, median, mx, var = s.mean(), np.median(s), s.max(), s.var()
    if median >= 0.55 or (mean >= 0.45 and var > 0.03):
        return "fake"
    if mean <= 0.40 and mx < 0.65 and var < 0.02:
        return "real"
    return "fake" if median >= 0.50 else "real"


def server_image_verdict(vision_score, fft_score):
    """Copied from predict_image in app.py."""
    fused = vision_score * 0.85 + fft_score * 0.15
    return "fake" if fused >= 0.60 else ("real" if fused <= 0.40 else "inconclusive")


# ------------------------------------------------------------------
#  Metrics
# ------------------------------------------------------------------
def safe_auc(y, p):
    try:
        return roc_auc_score(y, p) if len(set(y)) == 2 else float("nan")
    except ValueError:
        return float("nan")


def summarize(y, p):
    acc = float(((p >= 0.5).astype(int) == y).mean())
    real_ok = float(((p < 0.5) & (y == 0)).sum() / max((y == 0).sum(), 1))
    fake_ok = float(((p >= 0.5) & (y == 1)).sum() / max((y == 1).sum(), 1))
    return {"acc": acc, "auc": safe_auc(y, p), "real_ok": real_ok, "fake_ok": fake_ok}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["video", "image"], default="video")
    ap.add_argument("--real", help="folder of real videos/images")
    ap.add_argument("--fake", help="folder of fake videos/images")
    ap.add_argument("--frames", type=int, default=20, help="video: frames sampled per video (server uses 20)")
    ap.add_argument("--limit", type=int, default=0, help="image: max images per class (0 = all)")
    ap.add_argument("--models", help="comma-separated model ids (default: server models + your model)")
    args = ap.parse_args()
    image_mode = args.mode == "image"
    unit = "image" if image_mode else "video"
    base = os.path.join(PROJECT, "training_images" if image_mode else "training_videos")
    real_dir = args.real or os.path.join(base, "real")
    fake_dir = args.fake or os.path.join(base, "fake")

    models = MODELS
    if args.models:
        wanted = [m.strip() for m in args.models.split(",")]
        models = [(m, dict(MODELS).get(m, 0.0)) for m in wanted]

    if image_mode:
        print("\n== Loading images ==")
        samples = extract_images(real_dir, fake_dir, args.limit)
    else:
        print(f"\n== Extracting frames ({args.frames} per video) ==")
        samples = extract_dataset(real_dir, fake_dir, args.frames)
    items = sorted({s["video"] for s in samples})
    y_frame = np.array([s["label"] for s in samples])
    y_item = np.array([int(v.startswith("fake/")) for v in items])
    n_real, n_fake = int((y_item == 0).sum()), int((y_item == 1).sum())
    face_rate = np.mean([s["face"] for s in samples]) * 100
    print(f"\n{len(items)} {unit}s ({n_real} real, {n_fake} fake), {len(samples)} frames, face found in {face_rate:.0f}%")

    print("\n== Scoring ==")
    frame_scores, failed = {}, {}
    for model_id, _ in models:
        try:
            frame_scores[model_id] = score_model(model_id, samples)
        except Exception as e:
            failed[model_id] = f"{type(e).__name__}: {str(e)[:150]}"
            print(f"  ✖ {model_id}: {failed[model_id]}")
    if not frame_scores:
        sys.exit("No model could be scored.")

    # Current server ensemble (weighted average per frame)
    ens_w = {m: w for m, w in models if w > 0 and m in frame_scores}
    if ens_w:
        tot = sum(ens_w.values())
        frame_scores["CURRENT SERVER ENSEMBLE"] = sum(frame_scores[m] * w for m, w in ens_w.items()) / tot

    # Per-item aggregation: mean of frame scores (images have exactly one frame)
    idx_by_item = {v: [i for i, s in enumerate(samples) if s["video"] == v] for v in items}
    item_scores = {m: np.array([sc[idx_by_item[v]].mean() for v in items]) for m, sc in frame_scores.items()}

    rows = [(m, summarize(y_item, item_scores[m]), summarize(y_frame, frame_scores[m])) for m in frame_scores]

    # Replay the server's real decision logic
    server_verdicts = None
    if "CURRENT SERVER ENSEMBLE" in frame_scores:
        ens = frame_scores["CURRENT SERVER ENSEMBLE"]
        if image_mode:
            server_verdicts = []
            for v in items:
                i = idx_by_item[v][0]
                fft = frequency_artifact_score(Image.open(samples[i]["original"]).convert("RGB"))
                server_verdicts.append(server_image_verdict(float(ens[i]), fft))
        else:
            server_verdicts = [server_video_verdict(ens[idx_by_item[v]]) for v in items]
        truth = ["fake" if t else "real" for t in y_item]
        server_acc = float(np.mean([sv == t for sv, t in zip(server_verdicts, truth)]))
        server_real_ok = sum(sv == "real" and t == "real" for sv, t in zip(server_verdicts, truth)) / max(n_real, 1)
        server_fake_ok = sum(sv == "fake" and t == "fake" for sv, t in zip(server_verdicts, truth)) / max(n_fake, 1)
        n_inconclusive = server_verdicts.count("inconclusive")

    # ---------- print ----------
    label_acc = f"{unit.capitalize()} acc"
    head = f"{'Model':46s} {label_acc:>9s} {'AUC':>6s} {'Real OK':>8s} {'Fake OK':>8s}" + ("" if image_mode else f" | {'Frame acc':>9s}")
    print("\n" + head + "\n" + "-" * len(head))
    for m, fv, ff in rows:
        flag = "  ⚠ reversed?" if fv["auc"] == fv["auc"] and fv["auc"] < 0.35 else ""
        line = f"{m:46s} {fv['acc']*100:8.1f}% {fv['auc']:6.3f} {fv['real_ok']*100:7.1f}% {fv['fake_ok']*100:7.1f}%"
        print(line + ("" if image_mode else f" | {ff['acc']*100:8.1f}%") + flag)
    if server_verdicts is not None:
        name = f"CURRENT SERVER {unit.upper()} VERDICT (rules)"
        extra = f"   ({n_inconclusive} inconclusive)" if n_inconclusive else ""
        print(f"{name:46s} {server_acc*100:8.1f}% {'':6s} {server_real_ok*100:7.1f}% {server_fake_ok*100:7.1f}%{extra}")
    for m, err in failed.items():
        print(f"{m:46s} FAILED: {err}")
    print(f"\nReal OK = real {unit}s correctly called real.  Fake OK = fake {unit}s correctly caught.")

    # ---------- save ----------
    os.makedirs(RESULTS_DIR, exist_ok=True)
    csv_name = "per_image.csv" if image_mode else "per_video.csv"
    report_name = "evaluation_report_images.md" if image_mode else "evaluation_report.md"
    with open(os.path.join(RESULTS_DIR, csv_name), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow([unit, "true_label"] + list(item_scores) + (["server_verdict"] if server_verdicts else []))
        for i, v in enumerate(items):
            w.writerow([v, "fake" if y_item[i] else "real"] + [round(float(item_scores[m][i]), 4) for m in item_scores]
                       + ([server_verdicts[i]] if server_verdicts else []))

    now = dt.datetime.now().strftime("%Y-%m-%d %H:%M")
    detail = "" if image_mode else f"{args.frames} frames per video, {len(samples)} frames total, "
    md = [
        f"# Sentinel AI — deepfake {unit} evaluation (Step 1 baseline)", "",
        f"Generated {now}. {len(items)} {unit}s ({n_real} real, {n_fake} fake), {detail}"
        f"face detected in {face_rate:.0f}%.", "",
        ("Image verdict per model = its fake score, threshold 0.5." if image_mode
         else "Video verdict = mean fake score of the video's frames, threshold 0.5."), "",
        f"| Model | {unit.capitalize()} accuracy | AUC | Real {unit}s correct | Fake {unit}s caught |"
        + ("" if image_mode else " Frame accuracy |"),
        "|---|---|---|---|---|" + ("" if image_mode else "---|"),
    ]
    for m, fv, ff in rows:
        md.append(f"| {m} | {fv['acc']*100:.1f}% | {fv['auc']:.3f} | {fv['real_ok']*100:.1f}% | {fv['fake_ok']*100:.1f}% |"
                  + ("" if image_mode else f" {ff['acc']*100:.1f}% |"))
    if server_verdicts is not None:
        inc = f" ({n_inconclusive} inconclusive)" if n_inconclusive else ""
        md.append(f"| **Current server {unit} verdict (rules)**{inc} | {server_acc*100:.1f}% | | "
                  f"{server_real_ok*100:.1f}% | {server_fake_ok*100:.1f}% |" + ("" if image_mode else " |"))
    if failed:
        md += ["", "Failed to load: " + ", ".join(failed)]
    if n_real < 10 or n_fake < 10:
        md += ["", f"⚠️ Only {n_real} real and {n_fake} fake {unit}s — results are indicative only. Aim for 10+ of each."]
    with open(os.path.join(RESULTS_DIR, report_name), "w", encoding="utf-8") as f:
        f.write("\n".join(md) + "\n")

    print(f"\nSaved: training/results/{report_name} and {csv_name}")
    print("Face crops for Step 2: training/face_crops/")
    if n_real < 10 or n_fake < 10:
        print(f"⚠️ Only {n_real} real / {n_fake} fake {unit}s — add more for reliable numbers.")


if __name__ == "__main__":
    main()
