# backend/download_models.py
import os
import requests
from tqdm import tqdm

print("📥 Sentinel AI - Downloading Pre-trained Models")
print("="*50)

# Create models directory
os.makedirs("models/deepfake", exist_ok=True)
os.makedirs("models/voice", exist_ok=True)
os.makedirs("models/url", exist_ok=True)

print("✅ Directory structure created")

# Note: Actual model files will be downloaded on first run
# The EfficientNet model will be loaded from tensorflow directly

print("\n✅ Setup complete!")
print("📌 Next steps:")
print("   1. Run: python app.py")
print("   2. The models will load automatically on first use")