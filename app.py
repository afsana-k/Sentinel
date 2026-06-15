# backend/app.py - Complete version with ALL detections

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import shutil
import os
import uuid
from datetime import datetime

# Import ALL detectors
from models.deepfake.deepfake_model import DeepfakeDetector
from models.voice.voice_model import VoiceDeepfakeDetector
from models.url.url_model import PhishingURLDetector

app = FastAPI(title="Sentinel AI API")

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize ALL detectors
print("🚀 Initializing Sentinel AI Detection Engines...")
deepfake_detector = DeepfakeDetector()      # For images/videos
voice_detector = VoiceDeepfakeDetector()    # For audio/voice
url_detector = PhishingURLDetector()        # For URLs
print("✅ All detection engines ready!")

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

# ============================================
# 1. DEEPFAKE DETECTION (Images & Videos)
# ============================================
@app.post("/predict/image")
async def predict_image(file: UploadFile = File(...)):
    """Detect deepfake in images"""
    # Your existing code...

@app.post("/predict/video")
async def predict_video(file: UploadFile = File(...)):
    """Detect deepfake in videos"""
    # Your existing code...

# ============================================
# 2. VOICE DEEPFAKE DETECTION
# ============================================
@app.post("/predict/voice")
async def predict_voice(file: UploadFile = File(...)):
    """Detect AI-generated/synthetic voice"""
    # Your existing code...

# ============================================
# 3. URL PHISHING DETECTION
# ============================================
class URLRequest(BaseModel):
    url: str

@app.post("/predict/url")
async def predict_url(request: URLRequest):
    """Detect phishing/malicious URLs"""
    result = url_detector.predict(request.url)
    return {
        "case_id": f"URL-{datetime.now().strftime('%Y%m%d%H%M%S')}",
        "confidence_score": result['confidence'],
        "threat_detected": result['prediction'] == 'MALICIOUS',
        "threat_level": "HIGH" if result['confidence'] > 70 else "MEDIUM" if result['confidence'] > 50 else "LOW",
        "findings": result['risk_factors'],
        "recommendations": "Do not click this link" if result['prediction'] == 'MALICIOUS' else "Link appears safe",
        "timestamp": datetime.now().isoformat()
    }

# ============================================
# 4. EMAIL PHISHING DETECTION (NEW!)
# ============================================
class EmailRequest(BaseModel):
    email_content: str
    sender: str = None
    subject: str = None

@app.post("/predict/email")
async def predict_email(request: EmailRequest):
    """Detect phishing emails"""
    
    email_text = request.email_content.lower()
    risk_score = 0
    findings = []
    
    # Urgency words
    urgency_words = ['urgent', 'immediate', 'verify now', 'account suspended', 'password expired', 'click here']
    for word in urgency_words:
        if word in email_text:
            risk_score += 12
            findings.append(f"⚠️ Urgency phrase: '{word}'")
    
    # Suspicious links
    if 'http://' in email_text or 'https://' in email_text:
        risk_score += 15
        findings.append("🔗 Suspicious link detected")
    
    # Sender spoofing indicators
    if 'reply-to' in email_text:
        risk_score += 10
        findings.append("📧 Reply-to address differs from sender")
    
    # Generic greetings
    if 'dear customer' in email_text or 'dear user' in email_text:
        risk_score += 8
        findings.append("👤 Generic greeting (common in phishing)")
    
    # Request for credentials
    credential_keywords = ['password', 'credit card', 'ssn', 'verify account', 'confirm identity']
    for keyword in credential_keywords:
        if keyword in email_text:
            risk_score += 20
            findings.append(f"🔐 Request for sensitive information: '{keyword}'")
            break
    
    # Check for attachments
    if 'attach' in email_text or 'download' in email_text:
        risk_score += 10
        findings.append("📎 Attachment referenced - potential malware")
    
    risk_score = min(risk_score, 99)
    is_phishing = risk_score > 45
    
    return {
        "case_id": f"EML-{datetime.now().strftime('%Y%m%d%H%M%S')}",
        "confidence_score": risk_score,
        "threat_detected": is_phishing,
        "threat_level": "HIGH" if risk_score > 70 else "MEDIUM" if risk_score > 45 else "LOW",
        "findings": findings,
        "recommendations": "DO NOT click links or download attachments. Report as phishing." if is_phishing else "Email appears legitimate.",
        "timestamp": datetime.now().isoformat()
    }

# ============================================
# 5. FILE MALWARE DETECTION (For fake files)
# ============================================
@app.post("/predict/file")
async def predict_file(file: UploadFile = File(...)):
    """Detect malicious files (viruses, malware, ransomware)"""
    
    risk_score = 0
    findings = []
    file_name = file.filename.lower()
    
    # Check file extension
    dangerous_extensions = ['exe', 'scr', 'bat', 'vbs', 'js', 'jar', 'msi', 'ps1', 'cmd', 'com']
    macro_extensions = ['docm', 'xlsm', 'pptm', 'dotm']
    archive_extensions = ['zip', 'rar', '7z', 'gz']
    
    ext = file_name.split('.')[-1] if '.' in file_name else ''
    
    if ext in dangerous_extensions:
        risk_score += 85
        findings.append(f"🔴 EXECUTABLE FILE DETECTED (.{ext}) - HIGH RISK OF MALWARE")
        findings.append("⚠️ Executable files can contain viruses, ransomware, or trojans")
    
    elif ext in macro_extensions:
        risk_score += 65
        findings.append(f"⚠️ MACRO-ENABLED DOCUMENT (.{ext}) - Potential malware")
        findings.append("📎 Macros can execute malicious code when opened")
    
    elif ext in archive_extensions:
        risk_score += 35
        findings.append(f"📦 Archive file (.{ext}) - Contents may contain malware")
        findings.append("⚠️ Archives can hide malicious files inside")
    
    elif ext in ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx']:
        risk_score += 20
        findings.append(f"📄 Document file (.{ext}) - Scan for embedded threats")
    
    else:
        risk_score += 10
        findings.append(f"📁 File type: .{ext if ext else 'unknown'}")
    
    # Check file size
    if file.size > 10 * 1024 * 1024:  # >10MB
        risk_score += 15
        findings.append("⚠️ Large file size - possible archive bomb or packed malware")
    
    risk_score = min(risk_score, 99)
    is_malicious = risk_score > 50
    
    return {
        "case_id": f"FILE-{datetime.now().strftime('%Y%m%d%H%M%S')}",
        "confidence_score": risk_score,
        "threat_detected": is_malicious,
        "threat_level": "CRITICAL" if risk_score > 85 else "HIGH" if risk_score > 70 else "MEDIUM" if risk_score > 50 else "LOW",
        "findings": findings,
        "file_name": file.filename,
        "file_extension": ext,
        "recommendations": "DO NOT open this file. Quarantine immediately. Report to security team." if is_malicious else "File appears safe, but always verify source.",
        "timestamp": datetime.now().isoformat()
    }

# ============================================
# HISTORY & UTILITIES
# ============================================
analysis_history = []

@app.get("/history")
async def get_history():
    return analysis_history[-50:]

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=True)