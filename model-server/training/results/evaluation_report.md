# Sentinel AI — deepfake video evaluation (Step 1 baseline)

Generated 2026-12-19 06:32. 40 videos (20 real, 20 fake), 20 frames per video, 800 frames total, face detected in 97%.

Video verdict = mean fake score of the video's frames, threshold 0.5.

| Model | Video accuracy | AUC | Real videos correct | Fake videos caught | Frame accuracy |
|---|---|---|---|---|---|
| prithivMLmods/Deep-Fake-Detector-v2-Model | 47.5% | 0.458 | 15.0% | 80.0% | 47.1% |
| dima806/deepfake_vs_real_image_detection | 55.0% | 0.715 | 70.0% | 40.0% | 60.5% |
| Wvolf/ViT_Deepfake_Detection | 55.0% | 0.710 | 65.0% | 45.0% | 60.8% |
| afsanakaladi/sentinel-deepfake-vit-v2 | 50.0% | 0.375 | 100.0% | 0.0% | 50.0% |
| sentinel-deepfake-vit-v3 | 95.0% | 0.963 | 90.0% | 100.0% | 89.6% |
| CURRENT SERVER ENSEMBLE | 57.5% | 0.713 | 65.0% | 50.0% | 61.3% |
| **Current server video verdict (rules)** | 60.0% | | 60.0% | 60.0% | |
