"""Rules for judging a video by its checked moments (kept apart from app.py so they are easy to test).

A moment is {"t": seconds, "s": 0..1 worst detector score, "extra": True if it came from the second look}.
"""
STRONG = 0.70          # a moment this suspicious counts as a hit
LOOK_AGAIN = 0.40      # a moment this suspicious gets a second look
MIN_HITS = 2           # hits in a row at normal spacing -> part of the video is fake
MIN_HITS_CLOSE = 3     # hits in a row when second-look frames are included. Frames a fraction of a
                       # second apart look alike, so one more agreeing frame is not enough proof.
MAX_EXTRA = 8          # most extra frames per video (each costs 2 Sightengine operations)


def best_run(moments):
    """Longest stretch of hits in a row that is long enough to count, or None."""
    runs, run = [], []
    for m in sorted(moments, key=lambda m: m["t"]):
        if m["s"] >= STRONG:
            run.append(m)
        else:
            runs.append(run); run = []
    runs.append(run)
    good = [r for r in runs if sum(not m.get("extra") for m in r) >= MIN_HITS or len(r) >= MIN_HITS_CLOSE]
    return max(good, key=lambda r: (len(r), sum(m["s"] for m in r) / len(r))) if good else None


def second_look_times(moments, duration):
    """Times of extra frames around suspicious moments that nothing else confirms yet."""
    if not duration or best_run(moments) or separate_hits(moments):
        return []
    peaks = sorted((m for m in moments if m["s"] >= LOOK_AGAIN), key=lambda m: -m["s"])
    out = []
    for m in peaks:
        for off in ((-0.3, 0.3, -0.7, 0.7) if m["s"] >= STRONG else (-0.4, 0.4)):
            t = round(m["t"] + off, 2)
            if 0 <= t <= duration - 0.05 and len(out) < MAX_EXTRA and all(abs(t - o) > 0.1 for o in out):
                out.append(t)
    return out


# "No manipulation detected" is only given when every check is calm. Each limit is where that check
# stops being normal for real videos (12 real test clips: face behaviour never went above 7%).
CALM_BEHAVIOUR = 0.50
CALM_SENTINEL = 0.60


def warnings(moments, behaviour=None, sentinel=None, look_failed=False):
    """Reasons (short codes) why a video must not be called real. Empty list = every check is calm."""
    out = []
    peak = max(moments, key=lambda m: m["s"], default=None)
    if peak and peak["s"] >= LOOK_AGAIN:
        out.append({"code": "moment", "t": peak["t"], "score": round(peak["s"] * 100)})
        if look_failed:
            out.append({"code": "lookFailed"})
    if behaviour is not None and behaviour >= CALM_BEHAVIOUR:
        out.append({"code": "behaviour", "score": round(behaviour * 100)})
    if sentinel is not None and sentinel >= CALM_SENTINEL:
        out.append({"code": "sentinel", "score": round(sentinel * 100)})
    return out


FOCUS_LEVEL = 0.50     # Sentinel's own model finds this frame suspicious
MAX_FOCUS = 4          # most of the Sightengine checks that may go to such frames; the rest stay spread out


def pick_frames(pool, scores, areas, n):
    """Which frames to send to Sightengine: the ones our own model finds most suspicious first, and the
    rest spread over the whole video, taking the biggest (clearest) face in each stretch.
    pool = usable frame numbers in time order; scores / areas are looked up by frame number."""
    n = min(n, len(pool))
    focus = sorted((i for i in pool if scores[i] >= FOCUS_LEVEL), key=lambda i: -scores[i])[:min(MAX_FOCUS, n)]
    rest = [i for i in pool if i not in focus]
    k = min(n - len(focus), len(rest))
    spread = [max(rest[len(rest) * j // k:len(rest) * (j + 1) // k], key=lambda i: areas[i]) for j in range(k)]
    return sorted(focus + spread), sorted(focus)


SPOT = 0.50            # Sightengine never passed 0.08 on 35 frames of 7 known real videos (Dec 2026), so two
SPOT_GAP = 1.0         # separate moments at 0.50 or more, this many seconds apart, are not a coincidence


def separate_hits(moments):
    """Strongest hit of each separate suspicious spot, in time order (empty when there are fewer than two)."""
    spots = []
    for m in sorted(moments, key=lambda m: -m["s"]):
        if m["s"] >= SPOT and all(abs(m["t"] - o["t"]) >= SPOT_GAP for o in spots):
            spots.append(m)
    return sorted(spots, key=lambda m: m["t"]) if len(spots) >= 2 else []
