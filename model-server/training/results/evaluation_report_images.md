# Sentinel AI — deepfake image evaluation (Step 1 baseline)

Generated 2026-12-19 06:34. 200 images (100 real, 100 fake), face detected in 80%.

Image verdict per model = its fake score, threshold 0.5.

| Model | Image accuracy | AUC | Real images correct | Fake images caught |
|---|---|---|---|---|
| prithivMLmods/Deep-Fake-Detector-v2-Model | 20.5% | 0.102 | 31.0% | 10.0% |
| dima806/deepfake_vs_real_image_detection | 80.0% | 0.971 | 61.0% | 99.0% |
| Wvolf/ViT_Deepfake_Detection | 78.0% | 0.966 | 56.0% | 100.0% |
| afsanakaladi/sentinel-deepfake-vit-v2 | 49.5% | 0.420 | 99.0% | 0.0% |
| sentinel-deepfake-vit-v3 | 92.5% | 0.984 | 88.0% | 97.0% |
| CURRENT SERVER ENSEMBLE | 77.5% | 0.666 | 55.0% | 100.0% |
| **Current server image verdict (rules)** (59 inconclusive) | 52.5% | | 48.0% | 57.0% |
