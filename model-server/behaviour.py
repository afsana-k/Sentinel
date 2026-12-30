"""Sentinel behaviour checks for videos.

Tracks the face through the WHOLE video with MediaPipe Face Landmarker (478 points, Apache-2.0) and looks
for the moments where the face does something a real face doesn't:
  * the face changes (shape and skin tone jump) while the scene stays the same: the moment of a face swap
  * the face shape jumps or warps for a frame (beyond normal head movement)
  * the face twitches: it snaps out of place for a frame or two and straight back
  * the face brightness flickers while the background stays steady
  * the lips stop matching the voice
Close-ups (plain and with the tracking grid) are returned only for those abnormal moments, each with the
reason it was flagged.

These are supporting signals shown next to the detector score. They don't decide the verdict on their own.
"""
import base64
import os
import subprocess
import shutil

import cv2
import face_finder
import numpy as np

MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "face-landmarker", "face_landmarker.task")
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"

MAX_FRAMES = 600         # frames looked at across the whole video (keeps long videos fast)
MAX_RATE, MIN_RATE = 15.0, 2.0   # frames per second looked at
ZOOM_SIZE = 384          # the face is zoomed to this square before tracking
KEEP_SIZE = 256          # zoomed faces kept (as JPEG) so close-ups can be made for any moment
GREY_WIDTH = 480         # small copy used for brightness and scene-change measures
CLOSEUP_SIZE = 240
MAX_MOMENTS = 6

# A moment is "abnormal" only when it stands far out from the rest of the same video (robust z-score), and never
# across a scene cut or camera move. Limits checked on 20 real + 20 fake DFDC test videos (Dec 2026).
# On those videos the strongest real-video values were: face change 14.4, shape jump 23.9, flicker 12.8, so each
# limit sits above them (fakes reached up to 21.2 for jumps, so jumps only catch extreme warps).
Z_CHANGE, Z_JUMP, Z_FLICKER = 16.0, 25.0, 15.0
# Out-and-back movement in one step. Highest on 20 real videos: 0.037 (shape) and 0.026 (position).
TWITCH_SHAPE, TWITCH_MOVE = 0.045, 0.035
SCENE_CUT = 18.0               # mean grey-level change of the background that counts as a cut / camera move
LIP_WINDOW_S = 3.0
LIPSYNC_GOOD = 0.12
LIPSYNC_POOR = 0.08

L_EYE_OUT, R_EYE_OUT = 33, 263
NOSE_TIP, CHIN, FOREHEAD = 1, 152, 10
UPPER_LIP, LOWER_LIP = 13, 14
# rigid points only (eye corners, nose, forehead, sides of the face): they don't move when talking or smiling
SHAPE_POINTS = [33, 133, 362, 263, 1, 4, 168, 6, 234, 454, 10, 151]
SKIN_POINTS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400,
               377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]

REASONS = {
    "change": "Face changed while the scene stayed the same",
    "jump": "Face shape jumped or warped",
    "twitch": "Face twitched out of place and back",
    "flicker": "Face brightness flickered",
    "lips": "Lips stopped matching the voice",
}

_connections = None


def _find_face(frame_bgr):
    """Largest face in the frame as (centre x, centre y, size), or None."""
    faces = face_finder.find_faces(frame_bgr, 28)
    if not faces:
        return None
    x, y, fw, fh = faces[0]
    return (x + fw / 2, y + fh / 2, max(fw, fh))


def _mesh_lines():
    global _connections
    if _connections is None:
        from mediapipe.tasks.python import vision
        _connections = [(c.start, c.end) for c in vision.FaceLandmarksConnections.FACE_LANDMARKS_TESSELATION]
    return _connections


def _landmarker():
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision
    opts = vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=MODEL_PATH),
        running_mode=vision.RunningMode.IMAGE,
        num_faces=1,
        min_face_detection_confidence=0.5,
        min_face_presence_confidence=0.5,
    )
    return mp, vision.FaceLandmarker.create_from_options(opts)


def _jpeg_b64(img_rgb, quality=80):
    ok, buf = cv2.imencode(".jpg", cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, quality])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode() if ok else None


def _closeup(frame_rgb, pts):
    """Square face crop and the same crop with the tracking grid drawn on it."""
    x1, y1 = pts.min(0); x2, y2 = pts.max(0)
    side = int(max(x2 - x1, y2 - y1) * 1.3)
    if side < 20:
        return None, None
    padded = cv2.copyMakeBorder(frame_rgb, side, side, side, side, cv2.BORDER_CONSTANT, value=(24, 24, 27))
    a = int((x1 + x2) / 2 - side / 2) + side
    b = int((y1 + y2) / 2 - side / 2) + side
    crop = cv2.resize(padded[b:b + side, a:a + side], (CLOSEUP_SIZE, CLOSEUP_SIZE), interpolation=cv2.INTER_AREA)
    k = CLOSEUP_SIZE / side
    p = np.stack([(pts[:, 0] + side - a) * k, (pts[:, 1] + side - b) * k], 1).astype(int)
    overlay = crop.copy()
    for i, j in _mesh_lines():
        cv2.line(overlay, tuple(p[i]), tuple(p[j]), (34, 211, 238), 1, cv2.LINE_AA)
    for q in (L_EYE_OUT, R_EYE_OUT, 133, 362, NOSE_TIP, 61, 291, UPPER_LIP, LOWER_LIP, CHIN):
        cv2.circle(overlay, tuple(p[q]), 2, (250, 204, 21), -1, cv2.LINE_AA)
    return _jpeg_b64(crop), _jpeg_b64(cv2.addWeighted(overlay, 0.75, crop, 0.25, 0))


def _normalise(a):
    a = a - a.mean(0)
    return a / (np.linalg.norm(a) + 1e-9)


def _procrustes_residual(a, b):
    """Shape difference between two point sets after removing position, size and rotation."""
    a = _normalise(a); b = _normalise(b)
    u, _, vt = np.linalg.svd(a.T @ b)
    return float(np.linalg.norm(a @ (u @ vt) - b))


def _robust_z(x):
    x = np.asarray(x, np.float64)
    med = np.median(x)
    mad = np.median(np.abs(x - med)) * 1.4826 + 1e-6
    return (x - med) / mad


def _audio_envelope(path, times, window):
    """Voice loudness at each sampled time (None when there's no sound track)."""
    try:
        r = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                           capture_output=True, timeout=90)
        if r.returncode != 0 or len(r.stdout) < 16000:
            return None
        a = np.frombuffer(r.stdout, np.int16).astype(np.float32) / 32768.0
        a = np.diff(a, prepend=a[:1])
        half = max(1, int(window * 16000 / 2))
        env = []
        for t in times:
            i = int(t * 16000)
            seg = a[max(0, i - half): i + half]
            env.append(float(np.sqrt(np.mean(seg ** 2))) if len(seg) else 0.0)
        return np.array(env)
    except Exception:
        return None


def _fmt(t):
    return f"{int(t // 60):d}:{int(t % 60):02d}"


HAND_WEIGHT = 0.35


def analyze(path, crop=None):
    """Face checks and the hand check, side by side. crop: optional ffmpeg-style "w:h:x:y" picture area."""
    from concurrent.futures import ThreadPoolExecutor
    import hands
    with ThreadPoolExecutor(max_workers=1) as pool:
        job = pool.submit(hands.analyze, path, crop)
        out = _analyze_face(path, crop)
        try:
            found = job.result()
        except Exception as e:
            print(f"ℹ️ Hand check skipped: {e}")
            found = {"error": str(e)}
    return _add_hands(out, found)


def _add_hands(out, found):
    if "error" in out or "error" in found:
        return out
    ms = found["moments"]
    if ms:
        value = f"{len(ms)} moment{'s' if len(ms) != 1 else ''}: " + ", ".join(f"{_fmt(m['t'])} {m['reason'].lower()}" for m in ms[:3])
        status = "unusual"
    elif found["seconds"] < 1:
        value, status = None, "unknown"
    else:
        value, status = "None found", "normal"
    detail = ("No hands were clearly visible in this video." if status == "unknown" else
              "Looks for two hands that become one, or a hand that vanishes in plain view. AI-made videos often get hands wrong.")
    if found["partial"] and status != "unknown":
        detail += " This video is long, so 8 short stretches were checked."
    out["checks"].append({"id": "hands", "title": "Hand changes", "status": status, "value": value, "detail": detail})
    out["closeups"] = sorted(out["closeups"] + [{"t": m["t"], "image": m["image"], "mesh": m["mesh"], "reasons": [m["reason"]]}
                                                for m in ms if m.get("image")], key=lambda c: c["t"])
    if ms:
        out["score"] = round(100 - (100 - out.get("score", 0)) * (1 - HAND_WEIGHT))
        out.setdefault("scoreParts", []).append({"title": "Hand changes", "points": round(HAND_WEIGHT * 100)})
        unusual = [c["title"] for c in out["checks"] if c["status"] == "unusual"]
        out["summary"] = "Unusual: " + ", ".join(unusual)
        if out["closeups"]:
            out.pop("note", None)
    return out


def _analyze_face(path, crop=None):
    if not os.path.exists(MODEL_PATH):
        return {"error": "face landmark model missing"}
    cw = None
    if crop:
        cw, ch, cx0, cy0 = map(int, crop.split(":"))

    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = total / fps if total else 0.0
    rate = float(np.clip(MAX_FRAMES / max(duration, 1.0), MIN_RATE, MAX_RATE))
    step = max(1, int(round(fps / rate)))
    rate = fps / step

    mp, lm = _landmarker()
    rec = []
    box, misses = None, 0
    prev_bg_small = None
    idx = 0
    try:
        while True:
            if idx % step:
                if not cap.grab():
                    break
                idx += 1
                continue
            ok, fr = cap.read()
            if not ok:
                break
            t = idx / fps
            idx += 1
            if cw:
                fr = fr[cy0:cy0 + ch, cx0:cx0 + cw]
            h, w = fr.shape[:2]
            gs = GREY_WIDTH / w
            small_bgr = cv2.resize(fr, (GREY_WIDTH, max(1, int(h * gs))), interpolation=cv2.INTER_AREA)
            gray = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)

            if box is None or misses >= 3:
                box = _find_face(fr)
                misses = 0
            pts = None
            if box is not None:
                cx, cy, size = box
                half = int(size)
                a, b = int(cx - half), int(cy - half)
                c, d = a + 2 * half, b + 2 * half
                if half > 15:
                    win = np.full((2 * half, 2 * half, 3), 24, np.uint8)
                    sa, sb, sc, sd = max(0, a), max(0, b), min(w, c), min(h, d)
                    if sc > sa and sd > sb:
                        win[sb - b:sd - b, sa - a:sc - a] = fr[sb:sd, sa:sc]
                    zoom = cv2.resize(win, (ZOOM_SIZE, ZOOM_SIZE), interpolation=cv2.INTER_AREA)
                    zrgb = cv2.cvtColor(zoom, cv2.COLOR_BGR2RGB)
                    res = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=zrgb))
                    if res.face_landmarks:
                        zp = np.array([[q.x * ZOOM_SIZE, q.y * ZOOM_SIZE] for q in res.face_landmarks[0]], np.float32)
                        pts = np.stack([a + zp[:, 0] * (c - a) / ZOOM_SIZE, b + zp[:, 1] * (d - b) / ZOOM_SIZE], 1)
                        x1, y1 = pts.min(0); x2, y2 = pts.max(0)
                        nb = ((x1 + x2) / 2, (y1 + y2) / 2, max(x2 - x1, y2 - y1))
                        box = tuple(0.5 * o + 0.5 * n for o, n in zip(box, nb))
                        misses = 0

            # everything outside the face, used to tell scene cuts and camera moves from face changes
            bgmask = np.ones(gray.shape, bool)
            if pts is not None:
                sp = pts * gs
                bx1, by1 = sp.min(0).astype(int); bx2, by2 = sp.max(0).astype(int)
                pad = int(0.35 * (bx2 - bx1))
                bgmask[max(0, by1 - pad):by2 + pad, max(0, bx1 - pad):bx2 + pad] = False
            bg_only = np.where(bgmask, gray, 0)
            bg_small = cv2.resize(bg_only, (48, max(1, int(48 * gray.shape[0] / gray.shape[1]))), interpolation=cv2.INTER_AREA)
            cut = 0.0 if prev_bg_small is None else float(np.mean(np.abs(bg_small - prev_bg_small)))
            prev_bg_small = bg_small

            if pts is None:
                misses += 1
                rec.append({"t": t, "pts": None, "cut": cut})
                continue

            skin = np.zeros(gray.shape, np.uint8)
            cv2.fillPoly(skin, [(pts * gs)[SKIN_POINTS].astype(np.int32)], 1)
            skin_rgb = small_bgr[skin > 0].mean(0)[::-1] if skin.any() else np.array([np.nan] * 3)
            face_h = float(np.linalg.norm(pts[FOREHEAD] - pts[CHIN])) + 1e-6
            keep = cv2.resize(zoom, (KEEP_SIZE, KEEP_SIZE), interpolation=cv2.INTER_AREA)
            okj, kbuf = cv2.imencode(".jpg", keep, [cv2.IMWRITE_JPEG_QUALITY, 88])
            rec.append({
                "t": t, "pts": pts, "zp": zp * (KEEP_SIZE / ZOOM_SIZE), "img": kbuf.tobytes() if okj else None,
                "cut": cut,
                "mouth": float(np.linalg.norm(pts[UPPER_LIP] - pts[LOWER_LIP])) / face_h,
                "skin": float(gray[skin > 0].mean()) if skin.any() else np.nan,
                "skinrgb": skin_rgb,
                "bg": float(gray[bgmask].mean()) if bgmask.any() else np.nan,
            })
    finally:
        cap.release()
        lm.close()

    seen_idx = [i for i, r in enumerate(rec) if r.get("pts") is not None]
    out = {
        "framesLooked": len(rec),
        "framesWithFace": len(seen_idx),
        "secondsAnalysed": round(duration, 1),
        "wholeVideo": True,
        "closeups": [],
        "checks": [],
    }
    if len(seen_idx) < 10:
        out["note"] = "No clear face was visible long enough for behaviour checks."
        return out

    seen = [rec[i] for i in seen_idx]
    times = np.array([r["t"] for r in seen])
    n = len(seen)

    # Neighbouring tracked frames are compared only when there's no gap and no scene cut / camera move between them.
    gap = np.diff(times) > 1.6 / rate
    cuts = np.array([max(rec[k]["cut"] for k in range(seen_idx[i] + 1, seen_idx[i + 1] + 1)) for i in range(n - 1)])
    valid = ~gap & (cuts < SCENE_CUT)

    shape_step = np.array([_procrustes_residual(seen[i]["pts"][SHAPE_POINTS], seen[i + 1]["pts"][SHAPE_POINTS])
                           for i in range(n - 1)])
    full_step = np.array([_procrustes_residual(seen[i]["pts"], seen[i + 1]["pts"]) for i in range(n - 1)])
    rgb = np.array([r["skinrgb"] for r in seen], np.float64)
    tone_step = np.nan_to_num(np.linalg.norm(np.diff(rgb, axis=0), axis=1))
    skin = np.array([r["skin"] for r in seen]); bg = np.array([r["bg"] for r in seen])
    flick_step = np.nan_to_num(np.abs(np.diff(skin)) - np.abs(np.diff(bg)))

    # twitch: the face goes somewhere and comes straight back (out-and-back movement, not a normal head turn)
    twitch = np.zeros(n)       # in shape
    bounce = np.zeros(n)       # in position, as a share of the face height, minus normal onward movement
    mid = np.array([r["pts"][SHAPE_POINTS].mean(0) for r in seen])
    size = np.array([np.linalg.norm(r["pts"][FOREHEAD] - r["pts"][CHIN]) for r in seen]) + 1e-6
    for i in range(1, n - 1):
        if valid[i - 1] and valid[i]:
            back = _procrustes_residual(seen[i - 1]["pts"][SHAPE_POINTS], seen[i + 1]["pts"][SHAPE_POINTS])
            twitch[i] = max(0.0, min(shape_step[i - 1], shape_step[i]) - back)
            a, b, c = mid[i - 1], mid[i], mid[i + 1]
            bounce[i] = max(0.0, min(np.linalg.norm(b - a), np.linalg.norm(c - b)) - np.linalg.norm(c - a)) / size[i]

    flags = {}   # index into seen -> {reason: strength}
    maxz = {}

    def _flag(i, reason, strength):
        cur = flags.setdefault(int(i), {})
        cur[reason] = max(cur.get(reason, 0.0), float(strength))

    if valid.sum() >= 12:
        vi = np.where(valid)[0]
        zf = _robust_z(full_step[vi]); zt = _robust_z(tone_step[vi]); zs = _robust_z(shape_step[vi])
        zl = _robust_z(flick_step[vi])
        both_z = np.minimum(zf, zt) * (tone_step[vi] > 8.0)
        maxz = {"change": float(both_z.max()), "jump": float(zs.max()), "flicker": float((zl * (flick_step[vi] > 6.0)).max())}
        for k, i in enumerate(vi):
            # face changed: the whole face's shape AND its skin tone jump, while the background stays put
            if min(zf[k], zt[k]) >= Z_CHANGE and tone_step[i] > 8.0:
                _flag(i + 1, "change", min(zf[k], zt[k]))
            # the shape of eyes / nose / mouth / jaw jumps in one step
            if zs[k] >= Z_JUMP:
                _flag(i + 1, "jump", zs[k])
            # face brightness changes much more than the background's in one step
            if zl[k] >= Z_FLICKER and flick_step[i] > 6.0:
                _flag(i + 1, "flicker", zl[k])

    for i in range(1, n - 1):
        k = max(twitch[i] / TWITCH_SHAPE, bounce[i] / TWITCH_MOVE)
        if k >= 1.0:
            _flag(i, "twitch", 15.0 * k)

    # -------- lips vs voice, overall and in 3-second windows --------
    env = _audio_envelope(path, times, 1.0 / rate)
    corr_all, speech, lip_bad = None, False, 0
    if env is not None and len(env) == n and rate >= 6:
        mouth = np.array([r["mouth"] for r in seen])
        loud = env > max(0.004, np.percentile(env, 30) * 1.5)
        speech = loud.mean() > 0.25

        def _best_corr(m, e):
            best = -1.0
            for sh in range(-int(0.4 * rate), int(0.4 * rate) + 1):
                a = m[max(0, sh): len(m) + min(0, sh)]
                b = e[max(0, -sh): len(e) + min(0, -sh)]
                if len(a) > 6 and a.std() > 1e-4 and b.std() > 1e-6:
                    best = max(best, float(np.corrcoef(a, b)[0, 1]))
            return best

        if speech and mouth.std() > 1e-3:
            corr_all = _best_corr(mouth, env)
            win = max(8, int(LIP_WINDOW_S * rate))
            for s0 in range(0, n - win + 1, win):
                seg = slice(s0, s0 + win)
                if not valid[s0:s0 + win - 1].all() or loud[seg].mean() < 0.6 or mouth[seg].std() < 3e-3:
                    continue
                cwin = _best_corr(mouth[seg], env[seg])
                if cwin < -0.05:
                    lip_bad += 1
                    _flag(s0 + win // 2, "lips", 3.0 - cwin)

    # -------- abnormal moments -> close-ups (strongest first, at least 1 s apart) --------
    picked = []
    for i, reasons in sorted(flags.items(), key=lambda kv: -max(kv[1].values())):
        if all(abs(times[i] - times[j]) > 1.0 for j, _ in picked):
            picked.append((i, reasons))
        if len(picked) >= MAX_MOMENTS:
            break
    for i, reasons in sorted(picked, key=lambda kv: times[kv[0]]):
        r = seen[i]
        if r["img"] is None:
            continue
        img = cv2.cvtColor(cv2.imdecode(np.frombuffer(r["img"], np.uint8), 1), cv2.COLOR_BGR2RGB)
        plain, mesh = _closeup(img, r["zp"])
        if plain:
            out["closeups"].append({
                "t": round(float(r["t"]), 2), "image": plain, "mesh": mesh,
                "reasons": [REASONS[k] for k in sorted(reasons, key=lambda k: -reasons[k])],
            })
    out["moments"] = len(flags)

    def _moments_value(reason):
        ts = sorted(float(times[i]) for i, rs in flags.items() if reason in rs)
        if not ts:
            return None
        return f"{len(ts)} moment{'s' if len(ts) != 1 else ''}: " + ", ".join(_fmt(t) for t in ts[:4]) + ("…" if len(ts) > 4 else "")

    counts = {k: sum(1 for rs in flags.values() if k in rs) for k in REASONS}

    out["checks"].append({
        "id": "change", "title": "Face change", "status": "unusual" if counts["change"] else "normal",
        "value": _moments_value("change") or "None found",
        "detail": "The face's shape and skin tone suddenly changed while the scene didn't. This is what a face swap "
                  "switching on looks like.",
    })

    out["checks"].append({
        "id": "wobble", "title": "Face-shape jumps", "status": "unusual" if counts["jump"] else "normal",
        "value": _moments_value("jump") or "None found",
        "detail": "A real face keeps its shape from frame to frame. Some deepfakes warp or jitter around the eyes, nose or jaw.",
    })
    out["checks"].append({
        "id": "twitch", "title": "Face twitching", "status": "unusual" if counts["twitch"] else "normal",
        "value": _moments_value("twitch") or "None found",
        "detail": "The face snapped out of place for a split second and straight back. Real faces move smoothly; "
                  "AI-made ones can glitch like this.",
    })
    out["checks"].append({
        "id": "flicker", "title": "Face flicker", "status": "unusual" if counts["flicker"] else "normal",
        "value": _moments_value("flicker") or "None found",
        "detail": "Swapped faces can shimmer or change brightness between frames while the rest of the picture stays steady.",
    })

    if env is None:
        lip = ("unknown", None, "This video has no sound track.")
    elif not speech or corr_all is None:
        lip = ("unknown", None, "Not enough speech to compare with the lips.")
    else:
        st = "unusual" if (lip_bad or corr_all < LIPSYNC_POOR) else ("normal" if corr_all >= LIPSYNC_GOOD else "uncertain")
        lip = (st, _moments_value("lips") or f"overall match {max(0.0, corr_all) * 100:.0f}%",
               "The mouth should open and close with the speech. Lip-sync scams change the words, so the lips and voice drift apart.")
    out["checks"].append({"id": "lipsync", "title": "Lip-voice match", "status": lip[0], "value": lip[1], "detail": lip[2]})

    # Overall behaviour score (0-100): each unusual check adds suspicion, by how telling it is
    # (a face change or lip drift says more than flicker, which editing effects can also cause).
    weights = {"change": 0.60, "lipsync": 0.50, "wobble": 0.40, "twitch": 0.35, "flicker": 0.30}
    keep_clean = 1.0
    parts = []
    for c in out["checks"]:
        w = weights.get(c["id"], 0.0)
        if c["id"] == "flicker" and counts["flicker"] >= 5:
            w = 0.40
        p = w if c["status"] == "unusual" else w * 0.25 if c["status"] == "uncertain" else 0.0
        if p:
            keep_clean *= 1.0 - p
            parts.append({"title": c["title"], "points": round(p * 100)})
    out["score"] = round((1.0 - keep_clean) * 100)
    out["scoreParts"] = parts

    unusual = [c["title"] for c in out["checks"] if c["status"] == "unusual"]
    out["summary"] = ("Unusual: " + ", ".join(unusual)) if unusual else "No unusual face behaviour found"
    if not out["closeups"]:
        out["note"] = "No abnormal moments found across the whole video."
    out["raw"] = {"maxz": {k: round(v, 1) for k, v in maxz.items()}, "lipCorr": corr_all, "lipBad": lip_bad, **counts,
                  "twitch": round(float(twitch.max()), 4), "bounce": round(float(bounce.max()), 4)}
    return out
