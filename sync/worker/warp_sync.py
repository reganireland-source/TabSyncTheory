"""
Warp sync: the sync for songs a straight line cannot follow (a free-time intro, a ritard, a band that drifts).

  1. chroma_sync finds the offset and tempo scale from what notes sound, and warps the tab onto the recording;
  2. accuracy.refine tightens every bar against the recording's onsets;
  3. both that and the baseline sync (analyze.py's) are measured on onsets the refinement never saw, and the
     better one is named, so the caller can keep the baseline when this does not clearly win.

Usage: python warp_sync.py <timeline.json> <audio> [baseline-syncpoints.json|-] [drums|-]
Prints one line of JSON.
"""

import json
import sys

import numpy as np
import librosa

import accuracy as acc
import analyze as core
import chroma_sync

# The warp has to beat the baseline by this much on held-out onsets to be chosen
MIN_GAIN = 0.05
# A nudge this close to the refiner's limit means it likely locked onto a neighbouring beat
CAP_MARGIN_MS = 20.0


def main():
    baseline = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != "-" else None
    drums = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] != "-" else None
    print(json.dumps(solve(sys.argv[1], sys.argv[2], baseline, drums)))


def solve(timeline_path, audio_path, baseline_path=None, drums=None):
    """Warp the tab onto the recording; judged against `baseline_path` (a sync-points file) when one is given."""

    timeline = core.load_timeline(timeline_path)
    bars = timeline["bars"]
    ref_ms, _, _ = core.pick_reference(timeline)
    y, _ = librosa.load(audio_path, sr=core.SR, mono=True)
    duration_ms = 1000.0 * len(y) / core.SR
    y_detect, _ = core.analysis_signal(y, drums)
    env, grid, raw_env = core.onset_envelope_grid(y_detect)
    peaks = core.detect_peaks(raw_env)

    fit = chroma_sync.analyse(timeline, y, 12.0, 0.04, True)
    params = acc.parse_params([])  # defaults, held-out on
    fit_ms, judge_ms = ref_ms[::2], ref_ms[1::2]

    warp_points = [{"bar": p["bar"], "occurrence": 0, "ms": p["ms"]} for p in fit["syncPoints"]]
    refined, biggest = acc.refine(bars, fit_ms, peaks, (grid, env), warp_points, params)
    final = [{"bar": b["index"], "occurrence": 0, "ms": int(round(refined[i]))} for i, b in enumerate(bars)]

    after = acc.report(bars, judge_ms, peaks, final, params, duration_ms)
    out = {
        "chroma": {k: v for k, v in fit.items() if k != "syncPoints"},
        "refinedNudgeMs": round(biggest),
        "warp": {"hitRate": after["hitRate"], "chance": after["chanceHitRate"], "driftMs": after["driftRangeMs"], "spreadMs": after["spreadMs"]},
        "syncPoints": [{"bar": p["bar"], "ms": p["ms"]} for p in final],
    }
    chosen = "warp"
    if baseline_path:
        baseline = acc.load_sync(baseline_path)
        before = acc.report(bars, judge_ms, peaks, baseline, params, duration_ms)
        out["baseline"] = {"hitRate": before["hitRate"], "chance": before["chanceHitRate"], "driftMs": before["driftRangeMs"], "spreadMs": before["spreadMs"]}
        if after["hitRate"] < before["hitRate"] + MIN_GAIN:
            chosen = "baseline"
    if biggest >= params["maxshift"] - CAP_MARGIN_MS:
        chosen = "baseline" if baseline_path else chosen
        out["cappedNudge"] = True
    # Without a baseline the warp must at least beat chance clearly
    if not baseline_path and after["hitRate"] < 1.3 * after["chanceHitRate"]:
        chosen = "none"
    out["chosen"] = chosen
    return out


if __name__ == "__main__":
    main()
