"""Voice check for videos: listens to several short pieces from across the whole soundtrack, not only the middle.

The Sentinel voice model was trained on 6-second pieces, so 6-second pieces are checked. Pieces that hold talking are
preferred; when nothing sounds like talking (music, effects, silence) no score is given at all.
"""
import numpy as np

SR = 16000
PIECE_S = 6.0
MIN_SPEECH = 0.45      # how speech-like a piece must be (0..1) to be checked
FAKE = 0.80            # one piece this high sounds clearly AI-made
MIN_FAKE = 2           # ...and this many pieces must agree (one piece alone can be a mistake)


def speech_level(x):
    """0..1: how much a sound behaves like talking: loudness rises and falls with the syllables (2-8 times a second),
    has short gaps, and has a voice's changing pitch. Steady music, noise and silence score low."""
    x = np.asarray(x, dtype=np.float32)
    if len(x) < SR or float(np.sqrt(np.mean(x ** 2))) < 0.003:
        return 0.0
    hop, win = 160, 512
    n = (len(x) - win) // hop
    frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop][:n] * np.hanning(win)
    spec = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    freq = np.fft.rfftfreq(win, 1 / SR)
    env = np.sqrt(spec[:, (freq > 250) & (freq < 4000)].sum(1))
    loud = np.percentile(env, 95) + 1e-9
    gaps = float((env < 0.2 * loud).mean())                    # pauses between words
    e = np.log(env / loud + 0.02)
    mod = np.abs(np.fft.rfft((e - e.mean()) * np.hanning(len(e)))) ** 2
    mf = np.fft.rfftfreq(len(e), hop / SR)
    total = mod[(mf > 0.4) & (mf < 20)].sum() + 1e-9
    syllable = float(mod[(mf >= 2) & (mf <= 9)].sum() / total)
    depth = float(e.std())
    # pitch: strength of a 70-400 Hz period in the loud frames, and how much it moves
    pw = 640
    m = max(0, (len(x) - pw) // 320)
    fr = np.lib.stride_tricks.sliding_window_view(x, pw)[::320][:m]
    rms = np.sqrt((fr ** 2).mean(1))
    fr = fr[rms > 0.35 * np.percentile(rms, 90)]
    if len(fr) < 10:
        return 0.0
    f = np.fft.rfft(fr - fr.mean(1, keepdims=True), 2048, axis=1)
    ac = np.fft.irfft(np.abs(f) ** 2, axis=1)
    lo, hi = SR // 400, SR // 70
    seg = ac[:, lo:hi] / (ac[:, :1] + 1e-9)
    voiced = seg.max(1) > 0.45
    v = float(voiced.mean())
    score = (min(depth / 0.9, 1.0) * 0.4 + min(syllable / 0.5, 1.0) * 0.35 + min(gaps / 0.2, 1.0) * 0.25)
    return round(float(score * min(v / 0.25, 1.0)), 3)


def pick_pieces(audio, most=5):
    """[(start_sample, piece)]: the most speech-like piece from each part of the soundtrack, in time order."""
    win = int(SR * PIECE_S)
    if audio is None or len(audio) < SR * 2:
        return []
    if len(audio) <= win:
        return [(0, audio)] if speech_level(audio) >= MIN_SPEECH else []
    parts = min(most, max(1, int(np.ceil(len(audio) / win))))
    edges = np.linspace(0, len(audio) - win, parts + 1) if parts > 1 else np.array([0, len(audio) - win])
    out = []
    for a, b in zip(edges[:-1], edges[1:]):
        starts = np.unique(np.linspace(a, b, 6, endpoint=b == edges[-1]).astype(int))
        starts = [s for s in starts if not out or s >= out[-1][0] + win // 2]
        if not starts:
            continue
        level, st = max((speech_level(audio[s:s + win]), -s) for s in starts)
        if level >= MIN_SPEECH:
            out.append((-st, audio[-st:-st + win]))
    return out


def judge(points):
    """points = [{"t", "score" 0..1}] of the checked pieces -> what the voice says about the video."""
    if not points:
        return {"status": "noSpeech", "score": None, "pieces": 0, "flagged": 0}
    scores = [p["score"] for p in points]
    hits = [p for p in points if p["score"] >= FAKE]
    mean = float(np.mean(scores))
    need = 1 if len(points) == 1 else MIN_FAKE
    fake = len(hits) >= need and mean >= 0.55
    top = max(points, key=lambda p: p["score"])
    return {"status": "fake" if fake else "calm" if mean <= 0.35 and not hits else "unsure",
            "score": mean, "pieces": len(points), "flagged": len(hits), "peak": top["t"], "peakScore": round(top["score"] * 100)}
