"""Hand check for videos: finds hands that vanish or merge in a way real hands don't.

Real hands blur, turn, overlap and leave the picture all the time, so a change in the NUMBER of hands means
nothing by itself. A moment only counts when the hand was clearly in view and calm just before it.
Uses Google's MediaPipe Hand Landmarker (21 points per hand, Apache-2.0).
"""
import os

import numpy as np

MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hand-landmarker", "hand_landmarker.task")
WIDTH = 640           # frames are shrunk so the longer side is this many pixels
RATE = 10.0           # frames per second looked at
STEADY = 5            # the hand must have been followed for this many looks before the moment
GONE = 5              # ...and stay gone for this many looks
BONES = [(0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8), (5, 9), (9, 10), (10, 11), (11, 12), (9, 13),
         (13, 14), (14, 15), (15, 16), (13, 17), (0, 17), (17, 18), (18, 19), (19, 20)]


def _size(p):
    return float(max(np.ptp(p[:, 0]), np.ptp(p[:, 1]))) + 1e-6


def _tracks(rec):
    """Follow each hand from look to look: [{"i": [look numbers], "p": [points], "c": [confidence]}]."""
    live, done = [], []
    for i, (_, hands, _) in enumerate(rec):
        free = list(range(len(hands)))
        for tr in sorted(live, key=lambda q: -len(q["i"])):
            last = tr["p"][-1]
            best = min(free, key=lambda h: np.linalg.norm(hands[h][0].mean(0) - last.mean(0)), default=None)
            if best is not None and np.linalg.norm(hands[best][0].mean(0) - last.mean(0)) < 0.8 * _size(last):
                free.remove(best)
                tr["i"].append(i); tr["p"].append(hands[best][0]); tr["c"].append(hands[best][2])
        done += [tr for tr in live if tr["i"][-1] != i]
        live = [tr for tr in live if tr["i"][-1] == i] + [{"i": [i], "p": [hands[h][0]], "c": [hands[h][2]]} for h in free]
    return done + live


def events(rec, cuts=None):
    """rec = [(t, [(points, side, confidence)], (height, width))]. Returns candidate moments with their measurements."""
    out, n = [], len(rec)
    cuts = cuts or set()
    for tr in _tracks(rec):
        e = tr["i"][-1]
        if len(tr["i"]) < STEADY or e + GONE >= n or any(c in cuts for c in range(e, e + GONE + 1)):
            continue
        p, (h, w) = tr["p"][-1], rec[e][2]
        s = _size(p); c = p.mean(0)
        x1, y1 = p.min(0); x2, y2 = p.max(0)
        near = lambda q: np.linalg.norm(q.mean(0) - c) / s
        later = min((near(q) for j in range(e + 1, min(n, e + 1 + GONE)) for q, _, _ in rec[j][1]), default=9.0)
        mates = min((near(q) for j in range(max(0, e - 2), e + 1) for q, _, _ in rec[j][1] if near(q) > 0.35 or j == e and q is not p),
                    default=9.0)
        steps = [np.linalg.norm(u.mean(0) - v.mean(0)) / s for u, v in zip(tr["p"][-4:], tr["p"][-3:])]
        sizes = [_size(q) / s for q in tr["p"][-4:]]
        out.append({"kind": "vanish", "pts": p, "k": e + 1, "t": rec[e + 1][0], "seen": len(tr["i"]),
                    "edge": float(min(x1, y1, w - x2, h - y2) / s), "size": s / max(h, w), "later": float(later),
                    "mates": float(mates), "move": float(max(steps, default=9)), "resize": float(max(sizes) - min(sizes)),
                    "conf": float(min(tr["c"][-4:]))})
    return out


# Limits: none of 40 normal videos (real hands, 57 disappearing hands) reaches them.
MIN_SIZE = 0.10       # share of the picture; smaller hands can't be judged
CALM_MOVE, CALM_RESIZE = 0.25, 0.30
CUT = 12.0            # change of the whole picture that counts as a scene cut
FULL_SECONDS, CHUNKS, CHUNK_SECONDS = 24.0, 8, 3.0   # longer videos: this many stretches of this length
REASONS = {"merge": "Two hands became one", "vanish": "Hand vanished in plain view"}


def judge(evs):
    """Keep only the moments a real hand doesn't produce."""
    out = []
    for e in evs:
        calm = e["size"] >= MIN_SIZE and e["edge"] > 0.1 and e["move"] < CALM_MOVE and e["resize"] < CALM_RESIZE
        if calm and e["conf"] >= 0.7 and e["later"] > 1.2 and e["mates"] > 1.6:
            out.append({**e, "strength": 1.5})
        elif calm and e["conf"] >= 0.8 and e["later"] > 0.6 and 0.6 < e["mates"] <= 1.6:
            out.append({**e, "kind": "merge", "strength": 2.0})
    return out


def _picture(frame_bgr, pts):
    """Square close-up of the hand, plain and with its points drawn."""
    import cv2
    from behaviour import CLOSEUP_SIZE, _jpeg_b64
    c, side = pts.mean(0), int(_size(pts) * 1.8)
    pad = cv2.copyMakeBorder(frame_bgr, side, side, side, side, cv2.BORDER_CONSTANT, value=(27, 24, 24))
    a, b = int(c[0] + side / 2), int(c[1] + side / 2)
    crop = cv2.cvtColor(cv2.resize(pad[b:b + side, a:a + side], (CLOSEUP_SIZE, CLOSEUP_SIZE)), cv2.COLOR_BGR2RGB)
    q = ((pts + side - [a, b]) * CLOSEUP_SIZE / side).astype(int)
    drawn = crop.copy()
    for u, v in BONES:
        cv2.line(drawn, tuple(map(int, q[u])), tuple(map(int, q[v])), (34, 211, 238), 2, cv2.LINE_AA)
    for p in q:
        cv2.circle(drawn, tuple(map(int, p)), 3, (250, 204, 21), -1, cv2.LINE_AA)
    return _jpeg_b64(crop), _jpeg_b64(drawn)


def analyze(path, crop=None, max_closeups=3):
    """{"seconds": hand time, "partial": bool, "moments": [{"t", "kind", "reason", "image", "mesh"}]} or {"error"}."""
    if not os.path.exists(MODEL_PATH):
        return {"error": "hand model missing"}
    import cv2
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    duration = (cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) / fps
    step = max(1, int(round(fps / RATE)))
    partial = duration > FULL_SECONDS
    starts = [duration * (i + 0.5) / CHUNKS - CHUNK_SECONDS / 2 for i in range(CHUNKS)] if partial else [0.0]
    length = CHUNK_SECONDS if partial else duration + 1
    box = tuple(map(int, crop.split(":"))) if crop else None
    lm = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=MODEL_PATH), running_mode=vision.RunningMode.VIDEO,
        num_hands=2, min_hand_detection_confidence=0.5))
    rec, small, cuts, prev, clock = [], [], set(), None, 0
    try:
        for s0 in starts:
            first, i = int(s0 * fps), 0
            if first:
                cap.set(cv2.CAP_PROP_POS_FRAMES, first)
            if rec:
                cuts.add(len(rec))
            while i < length * fps:
                if i % step:
                    if not cap.grab():
                        break
                    i += 1
                    continue
                ok, fr = cap.read()
                if not ok:
                    break
                if box:
                    fr = fr[box[3]:box[3] + box[1], box[2]:box[2] + box[0]]
                h, w = fr.shape[:2]
                k = WIDTH / max(h, w)
                sm = cv2.resize(fr, (int(w * k), int(h * k)), interpolation=cv2.INTER_AREA)
                tiny = cv2.resize(cv2.cvtColor(sm, cv2.COLOR_BGR2GRAY), (48, 48), interpolation=cv2.INTER_AREA).astype(np.float32)
                if prev is not None and np.abs(tiny - prev).mean() > CUT:
                    cuts.add(len(rec))
                prev = tiny
                clock += int(1000 / RATE)
                r = lm.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(sm, cv2.COLOR_BGR2RGB)), clock)
                H = [(np.array([[p.x * sm.shape[1], p.y * sm.shape[0]] for p in hh], np.float32), d[0].category_name, d[0].score)
                     for hh, d in zip(r.hand_landmarks, r.handedness)]
                rec.append(((first + i) / fps, H, sm.shape[:2]))
                small.append(cv2.imencode(".jpg", sm, [cv2.IMWRITE_JPEG_QUALITY, 88])[1] if H else None)
                i += 1
    finally:
        cap.release()
        lm.close()
    found = []
    for e in sorted(judge(events(rec, cuts)), key=lambda e: -e["strength"]):
        if all(abs(e["t"] - f["t"]) > 1.0 for f in found):
            found.append(e)
    out = []
    for e in found:
        m = {"t": round(float(e["t"]), 2), "kind": e["kind"], "reason": REASONS[e["kind"]]}
        at = e["k"] - 1      # a vanished hand is shown just before it goes
        if len(out) < max_closeups and small[at] is not None:
            m["image"], m["mesh"] = _picture(cv2.imdecode(small[at], 1), e["pts"])
        out.append(m)
    return {"seconds": round(sum(bool(x[1]) for x in rec) * step / fps, 1), "partial": partial,
            "moments": sorted(out, key=lambda m: m["t"])}
