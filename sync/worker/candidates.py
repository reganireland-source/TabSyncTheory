"""
Every way to sync one recording, side by side, each measured the same way.

  none      the tab starts with the recording and keeps its own tempo (nothing done)
  simple    one time shift for the whole song (the original auto-sync's simple mode)
  advanced  a tempo scale and per-bar corrections (the original auto-sync's advanced mode)
  warp      the tab warped onto the recording by the notes that sound, then tightened bar by bar
  drums     the tab's snare and kick hits fitted to the recording's, bar by bar (only when the tab has a drum track)

All are scored on the same held-out half of the tab's onsets: how many land on an onset in the recording against
how many would by chance, how far the error wanders between sections of the song, and how tightly it clusters. That
is what lets a person (or the caller) pick one.

Usage: python candidates.py <timeline.json> <audio> [drums|-]
Prints one line of JSON.
"""

import json
import sys
import threading
import time

import numpy as np
import librosa

import accuracy as acc
import analyze as core
import drum_sync
import warp_sync


# Progress goes to stderr as lines starting "@@", for the server to pass on. `to` is where the bar is heading while the
# stage runs, so the page can keep it moving between reports; a tick every couple of seconds says the worker is alive.
_now = {"stage": "starting", "pct": 0, "to": 5, "msg": "Starting"}


def drums_trusted(m):
    """Whether a drum fit lifts clearly above chance: by a fixed amount, or by half of what a perfect fit could."""
    lift = m["hitRate"] - m["chance"]
    return lift >= DRUMS_MIN_LIFT or lift >= DRUMS_MIN_SHARE * (1.0 - m["chance"])


def progress(stage, pct, to, msg, **extra):
    _now.update(stage=stage, pct=pct, to=to, msg=msg)
    print("@@" + json.dumps({"type": "stage", **_now, **extra}), file=sys.stderr, flush=True)


def _heartbeat():
    while True:
        time.sleep(2)
        print("@@" + json.dumps({"type": "tick", **_now}), file=sys.stderr, flush=True)


def waveform(y, bins=160):
    """The recording's loudness across its length, as small whole numbers, to draw while it is being worked on."""
    k = max(1, len(y) // bins)
    peaks = np.abs(y[: k * bins]).reshape(bins, k).max(axis=1)
    top = float(peaks.max()) or 1.0
    return [int(round(100 * v / top)) for v in peaks]


def level_of(hit, chance, spread, drift):
    """good / fair / poor, from how far above chance the tab lines up and how steady the error is."""
    lift = hit - chance
    if lift >= 0.3 and spread <= 45 and drift <= 45:
        return "good"
    if lift >= 0.12:
        return "fair"
    return "poor"


# The drum method only counts when it clearly lines the drums up: this far above chance, judged on the hits it did
# not fit. On a recording where guitars muddy the snare and kick it has too little to go on.
DRUMS_MIN_LIFT = 0.25
# A song with a dense drum part has a high chance rate, so a fixed lift is harsh on it (Pink Maggit: 0.86 against 0.62 by
# chance). Take a fit that closes at least this share of the gap between chance and a perfect score instead.
DRUMS_MIN_SHARE = 0.5


def points_text(points):
    return "\n".join(f"\\sync {p['bar']} 0 {p['ms']}" for p in points)


def main():
    timeline_path, audio_path = sys.argv[1], sys.argv[2]
    drums = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != "-" else None

    threading.Thread(target=_heartbeat, daemon=True).start()
    progress("load", 1, 8, "Reading the tab and the recording")
    timeline = core.load_timeline(timeline_path)
    bars = timeline["bars"]
    ref_ms, _, _ = core.pick_reference(timeline)
    y, _ = librosa.load(audio_path, sr=core.SR, mono=True)
    duration_ms = 1000.0 * len(y) / core.SR
    progress("listen", 8, 14, f"Loaded {duration_ms / 1000:.0f} s of audio and the tab's {len(bars)} bars", wave=waveform(y), seconds=round(duration_ms / 1000.0, 1), bars=len(bars))
    y_detect, _ = core.analysis_signal(y, drums)
    _, _, raw_env = core.onset_envelope_grid(y_detect)
    peaks = core.detect_peaks(raw_env)
    progress("onsets", 14, 20, f"Found {len(peaks)} attacks in the recording")
    params = acc.parse_params([])
    judge_ms = ref_ms[1::2]  # the half the warp's refinement never saw
    # With a drum track, every method is judged on the snare and kick hits: far fewer, and far less likely to line up by
    # luck, than every onset of a busy song
    progress("drums-listen", 20, 24, "Listening for snare and kick hits" if drums else "Looking for drum hits in the mix")
    drums_judge = drum_sync.Drums.build(timeline, audio_path, drums)
    basis = "drums" if drums_judge else "onsets"

    def measure(sync):
        if drums_judge:
            m = drums_judge.measure(sync)
            m["level"] = level_of(m["hitRate"], m["chance"], m["spreadMs"], m["driftMs"])
            return m
        r = acc.report(bars, judge_ms, peaks, sync, params, duration_ms)
        return {
            "hitRate": r["hitRate"],
            "chance": r["chanceHitRate"],
            "driftMs": r["driftRangeMs"],
            "spreadMs": r["spreadMs"],
            "biasMs": r["biasMs"],
            "barsPastEnd": r["barsPastAudioEnd"],
            "level": level_of(r["hitRate"], r["chanceHitRate"], r["spreadMs"], r["driftRangeMs"]),
        }

    out = []
    progress("none", 24, 26, "Measuring the tab as written")
    # 1. nothing
    out.append({"id": "none", "syncMethod": "simple", "simpleSync": 0, "advancedSync": "", "metrics": measure({"simple": 0.0}), "_sync": {"simple": 0.0}})

    # 2 + 3. the original engine: one run gives the simple offset and the advanced points
    progress("engine", 26, 50, "Fitting one shift, then shift and tempo (the original engine)")
    engine = core.solve(timeline_path, audio_path, drums, "advanced")
    out.append({
        "id": "engine-simple", "syncMethod": "simple", "simpleSync": engine["simpleSync"], "advancedSync": "",
        "engineZ": engine["simpleConfidenceZ"], "metrics": measure({"simple": float(engine["simpleSync"])}), "_sync": {"simple": float(engine["simpleSync"])},
        "detail": {"offsetMs": engine["simpleSync"]},
    })
    adv_points = [{"bar": p["bar"], "occurrence": 0, "ms": p["ms"]} for p in engine["syncPoints"]]
    out.append({
        "id": "engine-advanced", "syncMethod": "advanced", "simpleSync": 0, "advancedSync": points_text(engine["syncPoints"]),
        "engineZ": engine["advancedConfidenceZ"], "metrics": measure(adv_points), "_sync": adv_points,
        "detail": {"offsetMs": engine["offsetMs"], "scale": engine["scale"]},
    })

    # 4. warp
    progress("warp", 50, 88, "Following the music: matching notes, bending the match, tightening bar by bar")
    warp = warp_sync.solve(timeline_path, audio_path, None, drums)
    warp_points = [{"bar": p["bar"], "occurrence": 0, "ms": p["ms"]} for p in warp["syncPoints"]]
    out.append({
        "id": "warp", "syncMethod": "advanced", "simpleSync": 0, "advancedSync": points_text(warp["syncPoints"]),
        "metrics": measure(warp_points), "_sync": warp_points,
        "detail": {"offsetMs": warp["chroma"]["offsetMs"], "scale": warp["chroma"]["scale"], "chromaZ": warp["chroma"]["peakZ"], "biggestNudgeMs": warp["refinedNudgeMs"]},
    })

    # 5. drums
    if drums_judge:
        progress("drums", 88, 97, "Fitting snare and kick hits, bar by bar")
        # The engine's line says which bar is which; the drums place it to the millisecond
        found = drums_judge.solve(around=(engine["offsetMs"], engine["scale"]))
        drum_points = [{"bar": p["bar"], "occurrence": 0, "ms": p["ms"]} for p in found["syncPoints"]]
        out.append({
            "id": "drums", "syncMethod": "advanced", "simpleSync": 0, "advancedSync": points_text(found["syncPoints"]),
            "metrics": measure(drum_points), "_sync": drum_points,
            "detail": {"offsetMs": found["drums"]["offsetMs"], "scale": found["drums"]["scale"], "peakZ": found["drums"]["peakZ"], "biggestNudgeMs": found["refinedNudgeMs"], "snareHits": found["drums"]["snareHits"], "kickHits": found["drums"]["kickHits"]},
        })

    progress("compare", 97, 99, "Comparing the methods")
    # A weak drum fit says nothing: leave it out, and judge everything on the general onsets as before
    weak = [c for c in out if c["id"] == "drums" and not drums_trusted(c["metrics"])]
    skipped = None
    if weak:
        m = weak[0]["metrics"]
        skipped = {"hitRate": m["hitRate"], "chance": m["chance"]}
        progress("drums-weak", 97, 99, f"Drum fit too faint to trust ({round(100 * m['hitRate'])}% against {round(100 * m['chance'])}% by chance): leaving it out")
        out.remove(weak[0])
        drums_judge = None
        basis = "onsets"
        for c in out:
            c["metrics"] = measure(c["_sync"])
    for c in out:
        del c["_sync"]

    # Which to recommend: the best lift over chance, unless it is no clearer than doing nothing
    def lift(c):
        m = c["metrics"]
        return m["hitRate"] - m["chance"]

    ranked = sorted([c for c in out if c["id"] != "none"], key=lift, reverse=True)
    best = ranked[0]
    # Prefer the simpler method when it is within a hair of a more elaborate one
    for c in ranked[1:]:
        if lift(best) - lift(c) < 0.03 and c["id"] in ("engine-simple",) and best["id"] != "engine-simple":
            best = c
    for c in out:
        c["recommended"] = c is best and lift(c) >= 0.08
    progress("done", 100, 100, "Done")
    print(json.dumps({"candidates": out, "durationSeconds": round(duration_ms / 1000.0, 1), "onsetsJudged": int(len(judge_ms)), "judgedOn": basis, "drumsSkipped": skipped, "tabHasDrums": bool(len(drum_sync.tab_hits(timeline)[0]) >= drum_sync.MIN_EVENTS)}))


if __name__ == "__main__":
    main()
