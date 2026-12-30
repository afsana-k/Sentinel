from transformers import pipeline

MODEL_NAME = "Horizon-Labs/phishing-scam-detector-base"

print("Loading secondary phishing detection model...")

classifier = pipeline(
    "text-classification",
    model=MODEL_NAME,
    top_k=None
)

print("Secondary phishing model ready!")


def analyze_email(text):
    if not text or not text.strip():
        return {
            "verdict": "inconclusive",
            "confidence": 0,
            "scores": {},
            "error": "Empty email content"
        }

    results = classifier(text, truncation=True)

    scores = {
        item["label"].lower(): round(item["score"] * 100, 2)
        for item in results[0]
    }

    predicted_label = max(scores, key=scores.get)

    return {
        "verdict": predicted_label,
        "confidence": scores[predicted_label],
        "scores": scores
    }