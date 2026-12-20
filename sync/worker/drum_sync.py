"""
Sync the tab to a recording by its drums.

Most of the songs people play along to have a drum kit, and its snare and kick are the clearest landmarks in the mix:
loud, sharp, in a place on the spectrum few other things sit. The general onset detector hears every pluck of a guitar
and every hi-hat, so on a busy song a sync that is wrong by 100 ms still "lines up" a third of its onsets by chance.
This looks at the two instruments that matter instead.

  1. Audio: a snare curve (2.5 to 9 kHz) and a kick curve (35 to 130 Hz), each the positive change of the band's level.
  2. Tab: the snare (MIDI 37 to 40) and kick (35, 36) hits of its drum track.
  3. A global line (offset and a small tempo scale). A repeating drum loop fits nearly as well a few beats or bars
     away as in the right place, so the drums cannot say which bar is which. Given the line the general engine found
     (which can), they place it to the millisecond: the search is only a quarter second either side of it.
  4. A bar by bar path (Viterbi over small nudges, as accuracy.refine does) scored on those curves, twice: first
     coarse, then fine.

It needs a drum track with enough snare and kick hits in the tab; without one it says so and the other methods stand.

Usage: python drum_sync.py <timeline.json> <audio> [baseline-sync.json|-]
Prints one line of JSON.
"""

import json
import sys

import numpy as np
import librosa
import scipy.signal as ss

import accuracy as acc
import analyze as core

SR = 22050
HOP = 256
FRAME_MS = 1000.0 * HOP / SR

SNARE_MIDI = {37, 38, 39, 40}
KICK_MIDI = {35, 36}
SNARE_BAND = (2500.0, 9000.0)
KICK_BAND = (35.0, 130.0)
# A kick under a bass guitar is harder to find than a snare: it counts for less
SNARE_WEIGHT = 1.0
KICK_WEIGHT = 0.7
MIN_EVENTS = 24

# The global line, searched for the whole song only when no engine line is given
SCALE_SPAN = 0.025
SCALE_STEPS = 51
MIN_OFFSET_MS = -2000.0
MAX_OFFSET_MS = 20000.0
# When the engine's line is given: how far the drums may move it
SNAP_OFFSET_MS = 250.0
SNAP_SCALE = 0.012
SNAP_SCALE_STEPS = 25

# The bar by bar path: (window in bars, largest nudge in ms, price per step of change between windows)
PASSES = [(4, 400.0, 0.03), (2, 120.0, 0.05)]
STEP_MS = 10.0
# Lines refined and compared when solving, and when two lines are the same one
LINES_TRIED = 4
SAME_OFFSET_MS = 30.0
SAME_SCALE = 0.003

# Detected drum hits for judging: a hit counts as lined up when a peak of its own kind is this close
PEAK_THRESHOLD = 1.0
TOLERANCE_MS = 40.0


def features(y):
    """Snare and kick curves on a 11.6 ms grid, each scaled so its typical spike is about 1."""
    spec = np.abs(librosa.stft(y, n_fft=2048, hop_length=HOP))
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)

    def flux(lo, hi):
        band = np.log1p(10.0 * spec[(freqs >= lo) & (freqs < hi)])
        rise = np.maximum(0.0, np.diff(band, axis=1, prepend=band[:, :1])).sum(axis=0)
        rise = np.maximum(rise - ss.medfilt(rise, 31), 0.0)
        return (rise / (rise.std() + 1e-9)).astype(np.float32)

    return flux(*SNARE_BAND), flux(*KICK_BAND)


def tab_hits(timeline):
    """(times, weights, kinds) of the tab's snare and kick hits, sorted; kind 0 snare, 1 kick."""
    seen = {}
    for o in timeline.get("drumOnsets") or []:
        midi = o.get("midi")
        if midi in SNARE_MIDI:
            seen[(round(o["timeMs"], 1), 0)] = SNARE_WEIGHT
        elif midi in KICK_MIDI:
            seen[(round(o["timeMs"], 1), 1)] = KICK_WEIGHT
    order = sorted(seen)
    times = np.asarray([t for t, _ in order], dtype=float)
    kinds = np.asarray([k for _, k in order], dtype=int)
    weights = np.asarray([seen[key] for key in order], dtype=float)
    return times, weights, kinds


def peaks_of(curve):
    """Times (ms) of the audio's detected hits on one curve."""
    idx, _ = ss.find_peaks(curve, height=PEAK_THRESHOLD, distance=max(1, int(40.0 / FRAME_MS)))
    return idx * FRAME_MS


def sample(curve, times_ms):
    return np.interp(times_ms / FRAME_MS, np.arange(len(curve)), curve, left=0.0, right=0.0)


def fit_lines(times, weights, kinds, snare, kick, around=None, top=LINES_TRIED):
    """Offsets and tempo scales that put the tab's snare and kick hits on the audio's, by correlation: the best few
    that differ, best first, as [(offset_ms, scale, z)]. `around` is (offset_ms, scale) from the general engine: the
    search stays close to it."""
    n = len(snare)
    if around:
        lo, hi = int((around[0] - SNAP_OFFSET_MS) / FRAME_MS), int((around[0] + SNAP_OFFSET_MS) / FRAME_MS)
        scales = np.linspace(around[1] - SNAP_SCALE, around[1] + SNAP_SCALE, SNAP_SCALE_STEPS)
    else:
        lo, hi = int(MIN_OFFSET_MS / FRAME_MS), int(MAX_OFFSET_MS / FRAME_MS)
        scales = np.linspace(1.0 - SCALE_SPAN, 1.0 + SCALE_SPAN, SCALE_STEPS)
    size = 1 << int(np.ceil(np.log2(n + abs(hi) + abs(lo) + 8)))
    lags = np.arange(lo, hi + 1)
    terms = []
    for kind, curve in ((0, snare), (1, kick)):
        sel = kinds == kind
        if sel.any():
            terms.append((np.fft.rfft(curve, size), times[sel], weights[sel], weights[sel][0]))

    found = []
    for scale in scales:
        total = np.zeros(len(lags))
        for spectrum, t, w, share in terms:
            frames = np.round(t * scale / FRAME_MS).astype(int)
            keep = (frames >= 0) & (frames < n)
            if not keep.any():
                continue
            train = np.zeros(size)
            np.add.at(train, frames[keep], w[keep])
            # corr[d] = sum_t curve[t + d] * train[t]: the audio is d frames later than the tab says
            corr = np.fft.irfft(spectrum * np.conj(np.fft.rfft(train, size)), size)[lags % size]
            total += share * (corr - corr.mean()) / (corr.std() + 1e-9)
        peak = int(np.argmax(total))
        found.append((float(total[peak]), float(lags[peak] * FRAME_MS), float(scale), float((total[peak] - total.mean()) / (total.std() + 1e-9))))
    found.sort(reverse=True)
    lines = []
    for _, offset, scale, z in found:
        if all(abs(offset - o) >= SAME_OFFSET_MS or abs(scale - sc) >= SAME_SCALE for o, sc, _ in lines):
            lines.append((offset, scale, z))
        if len(lines) >= top:
            break
    return lines


def refine_path(bars, times, weights, kinds, snare, kick, positions, window, maxshift, smooth):
    """One Viterbi pass: a nudge for each window of bars, kept smooth from window to window."""
    n = len(bars)
    shifts = np.arange(-maxshift, maxshift + 1e-6, STEP_MS)
    starts = list(range(0, n, window))
    mapped, bi = acc.map_onsets(times, bars, positions)
    score = np.zeros((len(starts), len(shifts)))
    for w, a in enumerate(starts):
        sel = (bi >= a) & (bi < min(n, a + window))
        if not sel.any():
            continue
        t, wt, k = mapped[sel], weights[sel], kinds[sel]
        for j, shift in enumerate(shifts):
            s = np.where(k == 0, sample(snare, t + shift), sample(kick, t + shift))
            score[w, j] = (s * wt).sum() / wt.sum()
    peak = score.max(axis=1, keepdims=True)
    score = np.divide(score, peak, out=np.zeros_like(score), where=peak > 0)

    penalty = smooth * np.abs(shifts[:, None] - shifts[None, :]) / STEP_MS
    best = score[0].copy()
    back = []
    for w in range(1, len(starts)):
        cand = best[None, :] - penalty
        src = cand.argmax(axis=1)
        best = cand[np.arange(len(shifts)), src] + score[w]
        back.append(src)
    path = np.zeros(len(starts), dtype=int)
    path[-1] = int(best.argmax())
    for w in range(len(starts) - 1, 0, -1):
        path[w - 1] = back[w - 1][path[w]]
    chosen = shifts[path]

    # One nudge per window, spread smoothly: each bar start takes a blend of its window's nudge and its neighbour's
    per_bar = np.zeros(n)
    for w, a in enumerate(starts):
        per_bar[a:min(n, a + window)] = chosen[w]
    return positions + per_bar, float(np.abs(chosen).max())


class Drums:
    """The audio's snare and kick curves and the tab's snare and kick hits, ready to fit and to judge with.

    Every other hit of the tab is for fitting and the rest for judging, so a method is never marked on hits it was
    fitted to. `build` gives None when the tab has no usable drum track."""

    def __init__(self, timeline, y):
        self.bars = timeline["bars"]
        self.times, self.weights, self.kinds = tab_hits(timeline)
        self.duration_ms = 1000.0 * len(y) / SR
        self.snare, self.kick = features(y)
        self.peaks = {0: peaks_of(self.snare), 1: peaks_of(self.kick)}
        self.fit = np.arange(len(self.times)) % 2 == 0

    @classmethod
    def build(cls, timeline, audio_path, drums_path=None):
        times, _, _ = tab_hits(timeline)
        if len(times) < MIN_EVENTS:
            return None
        y, _ = librosa.load(drums_path or audio_path, sr=SR, mono=True)
        return cls(timeline, y)

    def measure(self, sync):
        """The same figures every method is shown with, on the drum hits it was not fitted to."""
        judged = ~self.fit
        params = acc.parse_params(["tolerance=%d" % int(TOLERANCE_MS)])
        r = acc.report(self.bars, self.times[judged], self.peaks, sync, params, self.duration_ms, kinds=self.kinds[judged])
        return {
            "hitRate": r["hitRate"],
            "chance": r["chanceHitRate"],
            "driftMs": r["driftRangeMs"],
            "spreadMs": r["spreadMs"],
            "biasMs": r["biasMs"],
            "barsPastEnd": r["barsPastAudioEnd"],
        }

    def objective(self, positions, t, w, k):
        """How well the fitted hits sit on the audio's snare and kick under these bar positions: mean strength."""
        mapped, _ = acc.map_onsets(t, self.bars, positions)
        strength = np.where(k == 0, sample(self.snare, mapped), sample(self.kick, mapped))
        return float((strength * w).sum() / w.sum())

    def path_from(self, offset, scale, t, w, k):
        starts = np.asarray([b["startMs"] for b in self.bars], dtype=float)
        positions = starts * scale + offset
        biggest = 0.0
        for window, maxshift, smooth in PASSES:
            positions, big = refine_path(self.bars, t, w, k, self.snare, self.kick, positions, window, maxshift, smooth)
            # Bar starts only ever move forward
            positions = np.maximum.accumulate(positions + np.arange(len(positions)) * 1e-3)
            biggest = max(biggest, big)
        return positions, biggest

    def solve(self, around=None):
        """Find the line, refine a path from each of the best few (and from `around`, the engine's offset and scale, when
        given), keep the path that fits the drums best. Returns the sync points and what was found."""
        t, w, k = self.times[self.fit], self.weights[self.fit], self.kinds[self.fit]
        lines = fit_lines(t, w, k, self.snare, self.kick, around)
        if around:
            lines.append((float(around[0]), float(around[1]), 0.0))
        best = None
        for offset, scale, z in lines:
            positions, biggest = self.path_from(offset, scale, t, w, k)
            score = self.objective(positions, t, w, k)
            if best is None or score > best[0]:
                best = (score, positions, biggest, offset, scale, z)
        _, positions, biggest, offset, scale, z = best
        points = [{"bar": b["index"], "occurrence": 0, "ms": int(round(positions[i]))} for i, b in enumerate(self.bars)]
        return {
            "syncPoints": [{"bar": p["bar"], "ms": p["ms"]} for p in points],
            "drums": {"offsetMs": round(offset), "scale": round(scale, 4), "peakZ": round(z, 1), "snareHits": int((self.kinds == 0).sum()), "kickHits": int((self.kinds == 1).sum()), "linesTried": len(lines)},
            "refinedNudgeMs": round(biggest),
            "result": self.measure(points),
        }


def solve(timeline_path, audio_path, baseline_path=None, drums=None, around=None):
    timeline = core.load_timeline(timeline_path)
    judge = Drums.build(timeline, audio_path, drums)
    if judge is None:
        return {"chosen": "none", "reason": "The tab has too few snare and kick hits to follow."}
    out = judge.solve(around)
    out["chosen"] = "drums"
    return out


def main():
    baseline = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != "-" else None
    print(json.dumps(solve(sys.argv[1], sys.argv[2], baseline)))


if __name__ == "__main__":
    main()
