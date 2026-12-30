"""Finds faces in a picture with YuNet (OpenCV's own face model, MIT licence, runs on this computer).

It replaced the 2001-style Haar finder, which often took dogs, fire or clothes for a face and missed faces from the side.
Boxes are returned as squares of the same size Haar used to give, because the Sentinel model learned from such crops.
If the YuNet file is missing, the old finder is used so the server still works.
"""
import os
import threading

import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "face-finder", "face_detection_yunet_2026may.onnx")
LOOK_SIDE = 640      # faces are looked for on a copy this big
MIN_SCORE = 0.7      # how sure YuNet must be
SQUARE = 0.95        # side of the square, compared with the height of YuNet's box

_lock = threading.Lock()   # the finder can only do one picture at a time
_yunet = _haar = None
try:
    _yunet = cv2.FaceDetectorYN.create(MODEL, "", (320, 320), MIN_SCORE, 0.3, 5000) if os.path.exists(MODEL) else None
except Exception as e:
    print(f"⚠️ New face finder could not start: {e}")
if _yunet is None:
    _local = os.path.join(HERE, "haarcascade_frontalface_default.xml")
    _haar = cv2.CascadeClassifier(_local)
    _haar = None if _haar.empty() else _haar

NAME = "YuNet" if _yunet is not None else "Haar (old)" if _haar is not None else None


def find_faces(bgr, min_side=20):
    """All faces as (x, y, side, side) in the picture's own pixels, biggest first."""
    if NAME is None:
        return []
    h, w = bgr.shape[:2]
    side = LOOK_SIDE if _yunet is not None else 960
    s = min(1.0, side / max(h, w))
    small = cv2.resize(bgr, (max(1, int(w * s)), max(1, int(h * s))), interpolation=cv2.INTER_AREA) if s < 1 else bgr
    boxes = []
    with _lock:
        if _yunet is not None:
            _yunet.setInputSize((small.shape[1], small.shape[0]))
            found = _yunet.detect(small)[1]
            for f in found if found is not None else []:
                a = float(f[3]) * SQUARE
                boxes.append((float(f[0] + f[2] / 2) - a / 2, float(f[1] + f[3] / 2) - a / 2, a))
        else:
            for x, y, fw, _ in _haar.detectMultiScale(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), 1.1, 5, minSize=(28, 28)):
                boxes.append((float(x), float(y), float(fw)))
    out = []
    for x, y, a in boxes:
        x1, y1 = max(0, int(round(x / s))), max(0, int(round(y / s)))
        x2, y2 = min(w, int(round((x + a) / s))), min(h, int(round((y + a) / s)))
        if min(x2 - x1, y2 - y1) >= min_side:
            out.append((x1, y1, x2 - x1, y2 - y1))
    return sorted(out, key=lambda b: b[2] * b[3], reverse=True)
