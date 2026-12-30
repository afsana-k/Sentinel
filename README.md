# Sentinel

Sentinel checks whether something is fake. Give it a photo, video, voice recording, link or email, and it gives you a verdict, a score and the reasons in plain words.

This is my BSc Computer Science project.

![Sentinel home page](docs/home.webp)

## What it checks

| Check | What you get |
|---|---|
| Photo and video | Whether a face looks real or generated, with a second look at suspicious moments in a video |
| Voice | Whether a recording is a real person or a cloned voice |
| Link | A risk score and the clues behind it |
| Email | Signs of phishing, and whether it really came from the address it shows |
| File converter | Turns files the detectors can't read into ones they can |

| Deepfake check | Link check |
|---|---|
| ![Deepfake check page](docs/deepfake.webp) | ![Link check page](docs/url.webp) |

## How it is built

- **Website** (`frontend/`): React, Vite, Material UI, Framer Motion
- **Backend** (`backend/`): Node.js, Express, MongoDB, JSON Web Tokens
- **Model server** (`model-server/`): Python, Flask, PyTorch, Transformers, scikit-learn, OpenCV, MediaPipe

The website talks to the backend. The backend handles accounts and cases, and asks the model server for a verdict.

Photo and video checks combine my own face model with Sightengine, an outside detection service. Link checks also look the address up in Google Safe Browsing, VirusTotal and URLhaus.

## Results

I trained three of the models: faces, voices and links. These are from tests in December 2026, on files the models had not seen in training.

| Test | Fakes caught | Real ones judged correctly |
|---|---|---|
| Video, 40 clips | 100% | 90% |
| Photos, 200 images | 97% | 88% |
| Voices, clean recordings | 97.1% | 95.7% |

The video and photo rows are for my face model on its own. Forty videos is a small test, so treat the 100% as a good sign, not a promise. Voices made by a tool the model never trained on are harder: it caught between 59% and 100%, depending on the tool.

The training notebooks and test reports are in `model-server/training/`.

## Run it on your computer

You need Node.js, Python 3, MongoDB and FFmpeg.

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env      # then fill in your own keys
npm run dev

# 2. Website, in a second terminal
cd frontend
npm install
cp .env.example .env
npm run dev

# 3. Model server, in a third terminal
cd model-server
pip install flask flask-cors torch transformers scikit-learn opencv-python mediapipe pillow ffmpeg-python soundfile scipy requests
python app.py
```

Then open http://localhost:5173. On Windows, `start-sentinel.bat` starts all three.

**The large model files are not in this repository**, because they are over GitHub's size limit. Without them, the photo and AI-picture checks use fallback models or are not available.

## Limits

Sentinel gives a warning, not proof. It can be wrong in both directions, so check important things another way too.

## Credits

- Voice training data: `garystafford/deepfake-audio-detection` and LibriSpeech test-clean, both CC BY 4.0
- AI-picture detector: OpenFake SwinV2, CC BY-NC 4.0, for non-commercial use only

Made by Afsana K. Contact: afzana200@gmail.com
