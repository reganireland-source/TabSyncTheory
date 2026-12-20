"""
Sync accuracy: how well do the tab's bars sit on the recording right now, and where do they drift?

analyze.py finds a sync. This module checks one, bar by bar, and can propose a better one. It reuses analyze.py's
audio features so both judge the recording the same way.

  report   per-bar residuals of the tab's onsets against the audio's onsets, through the sync that is saved
  refine   re-estimates every bar's position with a smooth, monotonic path (Viterbi over small offsets), which
           follows a live band's tempo wander instead of one straight line plus a few anchors

Usage:
  python accuracy.py report <timeline.json> <audio> <syncpoints.json> [drums|-] [key=value ...]
  python accuracy.py refine <timeline.json> <audio> <syncpoints.json> [drums|-] [key=value ...]

syncpoints.json: [{"bar": 0, "occurrence": 0, "ms": 1234}, ...]  (occurrence optional) or {"simple": 1234}
Parameters (key=value): tolerance, window, maxshift, smooth, step  (see PARAMS)
Prints one line of JSON.
"""

import json
import sys

import numpy as np
import librosa

import analyze as core

# Everything an adjustment screen may change, with the default and what it does.
PARAMS = {
    # Tab onset counts as "on" an audio onset when closer than this (ms). analyze.py uses 50, which is wide enough to
    # hide a 40 ms error; the report judges tighter.
    "tolerance": 30.0,
    # Bars per window when refining: a window is judged together, so one odd bar cannot move the path.
    "window": 2,
    # Largest correction to any bar's position, in ms, either way.
    "maxshift": 800.0,
    # Cost per ms of change between neighbouring windows. High keeps the path straight; low lets it follow the band.
    "smooth": 0.02,
    # Resolution of the search, in ms.
    "step": 10.0,
    # 1: fit the refinement on every other onset and judge it on the rest, so the "after" figures are not just the
    # fit admiring itself. The numbers a screen should quote.
    "holdout": 1.0,
}


def parse_params(args):
    params = dict(PARAMS)
    for arg in args:
        if "=" in arg:
            key, value = arg.split("=", 1)
            if key in params:
                params[key] = float(value)
    params["window"] = max(1, int(params["window"]))
    return params


# --- Sync points -----------------------------------------------------------


def load_sync(path):
    with open(path, "r", encoding="utf-8-sig") as f:
        data = json.load(f)
    return data


def bar_positions(bars, sync):
    """Audio time (ms) of every notated bar's start under a sync: points where given, straight lines between them."""
    if isinstance(sync, dict):
        offset = float(sync.get("simple", 0.0))
        return np.asarray([b["startMs"] + offset for b in bars], dtype=float)
    points = sorted(((int(p["bar"]), float(p["ms"])) for p in sync if int(p.get("occurrence", 0)) == 0))
    if not points:
        return np.asarray([b["startMs"] for b in bars], dtype=float)
    xs = np.asarray([b for b, _ in points], dtype=float)
    ys = np.asarray([m for _, m in points], dtype=float)
    idx = np.asarray([b["index"] for b in bars], dtype=float)
    out = np.interp(idx, xs, ys)
    # np.interp holds the end values flat; a bar beyond the last point keeps the tab's own tempo from there
    if len(points) >= 2:
        for i, b in enumerate(bars):
            if idx[i] > xs[-1]:
                out[i] = ys[-1] + (b["startMs"] - bars[int(xs[-1])]["startMs"])
            elif idx[i] < xs[0]:
                out[i] = ys[0] - (bars[int(xs[0])]["startMs"] - b["startMs"])
    return out


def map_onsets(ref_ms, bars, positions):
    """Tab onset times to audio times: each onset moves with the bar it is in, scaled to that bar's length."""
    starts = np.asarray([b["startMs"] for b in bars], dtype=float)
    ends = np.asarray([b["endMs"] for b in bars], dtype=float)
    ref = np.asarray(ref_ms, dtype=float)
    bi = np.clip(np.searchsorted(starts, ref, side="right") - 1, 0, len(bars) - 1)
    nxt = np.append(positions[1:], positions[-1] + (ends[-1] - starts[-1]))
    span = np.maximum(ends[bi] - starts[bi], 1.0)
    frac = (ref - starts[bi]) / span
    return positions[bi] + frac * (nxt[bi] - positions[bi]), bi


# --- Report ----------------------------------------------------------------


def residuals(mapped, peaks, tolerance):
    """Signed distance (ms) from each mapped onset to the nearest audio onset, and whether it is within tolerance."""
    order = np.searchsorted(peaks, mapped)
    left = peaks[np.clip(order - 1, 0, len(peaks) - 1)]
    right = peaks[np.clip(order, 0, len(peaks) - 1)]
    nearest = np.where(np.abs(left - mapped) <= np.abs(right - mapped), left, right)
    diff = nearest - mapped  # positive: the audio is later than the tab says
    return diff, np.abs(diff) <= tolerance


def residuals_typed(mapped, peaks, tolerance, kinds=None):
    """residuals(), or, when the onsets come in kinds (snare, kick), each kind against the audio's peaks of its own kind.
    `peaks` is then a dict from kind to peak times."""
    if kinds is None:
        return residuals(mapped, peaks, tolerance)
    diff = np.zeros(len(mapped))
    hit = np.zeros(len(mapped), dtype=bool)
    for kind, kind_peaks in peaks.items():
        sel = kinds == kind
        if sel.any() and len(kind_peaks):
            diff[sel], hit[sel] = residuals(mapped[sel], kind_peaks, tolerance)
    return diff, hit


def report(bars, ref_ms, peaks, sync, params, duration_ms, kinds=None):
    positions = bar_positions(bars, sync)
    mapped, bi = map_onsets(ref_ms, bars, positions)
    diff, hit = residuals_typed(mapped, peaks, params["tolerance"], kinds)
    near = np.abs(diff) <= 150.0  # beyond this the nearest peak is a different note, not an error in this one

    per_bar = []
    for i, bar in enumerate(bars):
        sel = (bi == i) & near
        count = int(((bi == i)).sum())
        per_bar.append({
            "bar": bar["index"],
            "startMs": round(float(positions[i])),
            "onsets": count,
            "hitRate": round(float(hit[bi == i].mean()), 3) if count else None,
            "medianMs": round(float(np.median(diff[sel]))) if sel.sum() >= 3 else None,
        })

    # Sections of 8 bars: where is the sync loose, and which way?
    sections = []
    for a in range(0, len(bars), 8):
        b = min(len(bars), a + 8)
        sel = (bi >= a) & (bi < b)
        close = sel & near
        sections.append({
            "fromBar": a,
            "toBar": b - 1,
            "hitRate": round(float(hit[sel].mean()), 3) if sel.any() else None,
            "medianMs": round(float(np.median(diff[close]))) if close.sum() >= 5 else None,
        })

    # What the same onsets would score by luck: shifted well away from where they belong, by amounts that are not a
    # whole beat, so a steady pulse cannot line them up again
    chance = float(np.mean([residuals_typed(mapped + shift, peaks, params["tolerance"], kinds)[1].mean() for shift in (-570.0, -410.0, -250.0, 250.0, 410.0, 570.0)]))

    overall_close = near
    median = float(np.median(diff[overall_close])) if overall_close.any() else 0.0
    spread = float(np.median(np.abs(diff[overall_close] - median))) if overall_close.any() else 0.0
    medians = [s["medianMs"] for s in sections if s["medianMs"] is not None]
    drift_range = (max(medians) - min(medians)) if medians else 0.0
    past_end = int((positions > duration_ms).sum())

    return {
        "tolerance": params["tolerance"],
        "hitRate": round(float(hit.mean()), 3),
        # The same measure for onsets moved off their place: the hit rate only means something against this
        "chanceHitRate": round(chance, 3),
        # A steady lead or lag everywhere: one offset away from right, or the audio device's latency
        "biasMs": round(median),
        # How tightly the onsets cluster round that: the tab and the playing agree this well
        "spreadMs": round(spread),
        # How much the typical error changes from one stretch of the song to another: this is drift
        "driftRangeMs": round(drift_range),
        "barsPastAudioEnd": past_end,
        "sections": sections,
        "bars": per_bar,
        "verdict": verdict(median, spread, drift_range, float(hit.mean()), chance, past_end),
    }


def verdict(bias, spread, drift, hit_rate, chance, past_end):
    """In words, what is wrong and what to do about it."""
    notes = []
    if past_end:
        notes.append(f"{past_end} bars are placed after the recording ends, so the recording is shorter than the tab or the sync has run long.")
    if drift > 120:
        notes.append(f"The error changes by {round(drift)} ms between sections: the recording's tempo wanders. Refine will follow it.")
    elif drift > 50:
        notes.append(f"A little drift ({round(drift)} ms between sections). Refine can tighten it.")
    if abs(bias) > 25 and drift <= 120:
        notes.append(f"Everything is {abs(round(bias))} ms {'late' if bias < 0 else 'early'}. Shift the offset by {round(bias)} ms.")
    if spread > 40:
        notes.append("The onsets are loosely clustered, so the recording differs from the tab in feel or notes; expect a looser fit.")
    if hit_rate < 1.5 * chance:
        notes.append("The tab's onsets line up barely better than chance: check this is the right recording, or re-run Auto-sync.")
    if not notes:
        notes.append("Tight and steady.")
    return notes


# --- Refine ----------------------------------------------------------------


def refine(bars, ref_ms, peaks, env_grid, sync, params):
    """
    Re-estimate where each bar starts. The audio's onset strength, summed over a window of bars' tab onsets, is a score
    for every possible nudge of that window; a Viterbi path over the nudges, with a price for changing between
    neighbouring windows, picks the best smooth set. Unlike independent anchors, a window can follow a drift that has
    already passed half a bar, because each nudge is relative to the current sync, which the path then replaces.
    """
    positions = bar_positions(bars, sync)
    n = len(bars)
    step = params["step"]
    shifts = np.arange(-params["maxshift"], params["maxshift"] + 1e-6, step)
    window = params["window"]
    starts = list(range(0, n, window))
    if not starts:
        return positions, 0.0

    mapped_all, bi = map_onsets(ref_ms, bars, positions)
    # Soft target: onset strength smoothed over about 25 ms, read at fractional positions
    grid_ms, env = env_grid

    def strength(times):
        return np.interp(times, grid_ms, env, left=0.0, right=0.0)

    score = np.zeros((len(starts), len(shifts)))
    for w, a in enumerate(starts):
        sel = (bi >= a) & (bi < min(n, a + window))
        if not sel.any():
            continue
        times = mapped_all[sel]
        for k, shift in enumerate(shifts):
            score[w, k] = strength(times + shift).mean()
    # Normalise each window so a loud window does not outweigh a quiet one
    peak = score.max(axis=1, keepdims=True)
    score = np.divide(score, peak, out=np.zeros_like(score), where=peak > 0)

    # Viterbi: stay close to the previous window's nudge
    penalty = params["smooth"] * np.abs(shifts[:, None] - shifts[None, :]) / step
    best = score[0].copy()
    back = []
    for w in range(1, len(starts)):
        cand = best[None, :] - penalty  # [to, from]
        src = cand.argmax(axis=1)
        best = cand[np.arange(len(shifts)), src] + score[w]
        back.append(src)
    path = np.zeros(len(starts), dtype=int)
    path[-1] = int(best.argmax())
    for w in range(len(starts) - 1, 0, -1):
        path[w - 1] = back[w - 1][path[w]]
    chosen = shifts[path]

    # One nudge per window, spread over its bars; light smoothing keeps bar starts monotonic
    per_bar = np.zeros(n)
    for w, a in enumerate(starts):
        per_bar[a:min(n, a + window)] = chosen[w]
    refined = positions + per_bar
    refined = np.maximum.accumulate(refined + np.arange(n) * 1e-3)
    return refined, float(np.abs(per_bar).max())


def main():
    if len(sys.argv) < 5 or sys.argv[1] not in ("report", "refine"):
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    mode, timeline_path, audio_path, sync_path = sys.argv[1:5]
    rest = sys.argv[5:]
    drums = rest[0] if rest and "=" not in rest[0] and rest[0] != "-" else None
    params = parse_params(rest)

    timeline = core.load_timeline(timeline_path)
    bars = timeline["bars"]
    ref_ms, _, _ = core.pick_reference(timeline)
    y, _sr = librosa.load(audio_path, sr=core.SR, mono=True)
    duration_ms = 1000.0 * len(y) / core.SR
    y_detect, _ = core.analysis_signal(y, drums)
    env, grid, raw_env = core.onset_envelope_grid(y_detect)
    peaks = core.detect_peaks(raw_env)
    sync = load_sync(sync_path)

    result = {"parameters": params, "durationSeconds": round(duration_ms / 1000.0, 1)}
    result["before"] = report(bars, ref_ms, peaks, sync, params, duration_ms)
    if mode == "refine":
        fit_ms, judge_ms = (ref_ms[::2], ref_ms[1::2]) if params["holdout"] else (ref_ms, ref_ms)
        refined, biggest = refine(bars, fit_ms, peaks, (grid, env), sync, params)
        result["before"] = report(bars, judge_ms, peaks, sync, params, duration_ms)
        points = [{"bar": b["index"], "occurrence": 0, "ms": int(round(refined[i]))} for i, b in enumerate(bars)]
        result["after"] = report(bars, judge_ms, peaks, points, params, duration_ms)
        result["biggestNudgeMs"] = round(biggest)
        result["syncPoints"] = [{"bar": p["bar"], "ms": p["ms"]} for p in points]
    print(json.dumps(result))


if __name__ == "__main__":
    main()
