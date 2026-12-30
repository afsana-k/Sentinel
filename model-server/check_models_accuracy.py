"""
Is each model right, random, or FLIPPED on my data?

  python check_models_accuracy.py image ../real_frames ../fake_frames
  python check_models_accuracy.py audio path/to/real_audio path/to/fake_audio
"""
import os
import subprocess
import sys
import tempfile

import numpy as np
import soundfile as sf
import torch
from PIL import Image
from transformers import (AutoFeatureExtractor, AutoImageProcessor,
                          AutoModelForAudioClassification, AutoModelForImageClassification)

IMAGE_MODELS = [
    "prithivMLmods/Deep-Fake-Detector-v2-Model",
    "dima806/deepfake_vs_real_image_detection",
    "Wvolf/ViT_Deepfake_Detection",
    "haywoodsloan/ai-image-detector-deploy",
    "Organika/sdxl-detector",
    "afsanakaladi/sentinel-deepfake-vit-v2",
]
AUDIO_MODELS = [
    "Vansh180/deepfake-audio-wav2vec2",
    "MelodyMachine/Deepfake-audio-detection-V2",
    "garystafford/wav2vec2-deepfake-voice-detector",
]
FAKE_WORDS = ("fake", "spoof", "artificial", "synthetic", "manipulated")


def fake_index(model):
    """Which output column means FAKE, based on the model's own label names."""
    for i, label in model.config.id2label.items():
        l = label.lower()
        if any(w in l for w in FAKE_WORDS):
            return int(i)
    return 1  # fallback: assume column 1


def load_audio_16k(path, seconds=8):
    """Any audio file -> 16 kHz mono (what wav2vec2 models expect)."""
    fd, wav = tempfile.mkstemp(suffix=".wav")
    os.close(fd)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", path, "-ac", "1",
                    "-ar", "16000", "-t", str(seconds), wav], check=True)
    audio, _ = sf.read(wav, dtype="float32")
    os.unlink(wav)
    return audio


def list_files(folder, exts):
    return sorted(os.path.join(folder, f) for f in os.listdir(folder) if f.lower().endswith(exts))


def main():
    task, real_dir, fake_dir = sys.argv[1], sys.argv[2], sys.argv[3]
    exts = (".png", ".jpg", ".jpeg", ".webp") if task == "image" else (".wav", ".mp3", ".flac", ".m4a", ".ogg")
    real, fake = list_files(real_dir, exts), list_files(fake_dir, exts)
    files = real + fake
    y = np.array([0] * len(real) + [1] * len(fake))  # 0 = real, 1 = fake
    print(f"{len(real)} real, {len(fake)} fake\n")

    for model_id in (IMAGE_MODELS if task == "image" else AUDIO_MODELS):
        try:
            if task == "image":
                proc = AutoImageProcessor.from_pretrained(model_id)
                model = AutoModelForImageClassification.from_pretrained(model_id).eval()
            else:
                proc = AutoFeatureExtractor.from_pretrained(model_id)
                model = AutoModelForAudioClassification.from_pretrained(model_id).eval()
        except Exception as e:
            print(f"{model_id}: could not load ({e})\n")
            continue

        fi = fake_index(model)
        scores = []
        for path in files:
            if task == "image":
                inputs = proc(images=Image.open(path).convert("RGB"), return_tensors="pt")
            else:
                inputs = proc(load_audio_16k(path), sampling_rate=16000, return_tensors="pt")
            with torch.no_grad():
                probs = torch.softmax(model(**inputs).logits, dim=-1)[0]
            scores.append(float(probs[fi]))

        p = np.array(scores)
        acc = ((p >= 0.5) == y).mean()
        status = "GOOD" if acc >= 0.65 else "FLIPPED -> set invert: True" if acc <= 0.35 else "RANDOM -> don't use"
        print(model_id)
        print(f"  labels: {model.config.id2label}  (reading column {fi} as FAKE)")
        print(f"  avg fake score: real files={p[y == 0].mean():.2f}  fake files={p[y == 1].mean():.2f}")
        print(f"  accuracy: {acc * 100:.1f}%  ->  {status}\n")


if __name__ == "__main__":
    main()