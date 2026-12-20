"""
Chroma sync: align a tab to a recording by what notes are sounding, not by when drums hit.

Onset matching (analyze.py) needs clear attacks, which a sparse acoustic ballad does not have. The pitch content does
carry: the tab says which of the twelve pitch classes sound at each moment, and the recording says the same through
its chroma. Sliding one against the other over offset and tempo scale gives a sharp peak when they agree, and the
size of the peak over the rest of the surface says how sure to be.

Two stages:
  1. a global fit (offset and tempo scale) as a first look and a confidence figure;
  2. a warping path (dynamic time warping) through the same chroma, which follows a free-time intro, a ritard or a band
     that drifts, and gives every bar its own start time.

Usage: python chroma_sync.py <timeline.json> <audio> [maxOffsetS=12] [scaleSpan=0.03] [path]
Prints one line of JSON; with `path` it adds a syncPoints list (one per bar).
"""

import json
import sys

import numpy as np
import librosa

SR = 22050
HOP_S = 0.1
HOP = int(SR * HOP_S)


def tab_chroma(timeline, frames):
    """12 x frames: the pitch classes the tab sounds in each frame, weighted by how long and how hard."""
    chroma = np.zeros((12, frames), dtype=np.float32)
    for note in timeline["noteOnsets"]:
        if note["channel"] == 9:  # drums
            continue
        start = int(note["timeMs"] / 1000.0 / HOP_S)
        end = max(start + 1, int((note["timeMs"] + min(note["durationMs"], 2500)) / 1000.0 / HOP_S))
        if start >= frames:
            continue
        chroma[int(note["midi"]) % 12, start:min(end, frames)] += (note["velocity"] / 127.0)
    return chroma


def audio_chroma(y):
    harmonic = librosa.effects.harmonic(y, margin=2.0)
    chroma = librosa.feature.chroma_stft(y=harmonic, sr=SR, n_fft=8192, hop_length=HOP)
    return chroma.astype(np.float32)


def normalise(chroma):
    """Each frame to unit length after compressing loud notes, so a strong chord does not outweigh a quiet one."""
    c = np.log1p(10.0 * chroma)
    norm = np.linalg.norm(c, axis=0, keepdims=True)
    return np.divide(c, norm, out=np.zeros_like(c), where=norm > 1e-6)


def correlate(a, t, lo, hi):
    """Score for each shift of the tab against the audio, summed over the twelve pitch classes (FFT)."""
    n = a.shape[1] + t.shape[1]
    size = 1 << int(np.ceil(np.log2(n)))
    fa = np.fft.rfft(a, size, axis=1)
    ft = np.fft.rfft(t, size, axis=1)
    corr = np.fft.irfft((fa * np.conj(ft)).sum(axis=0), size)
    # corr[k] = sum_f a[f + k] * t[f]: shift k frames means the tab's frame 0 sits at audio frame k
    shifts = np.arange(lo, hi + 1)
    return shifts, corr[shifts % size]


def main():
    timeline = json.load(open(sys.argv[1], encoding="utf-8-sig"))
    y, _ = librosa.load(sys.argv[2], sr=SR, mono=True)
    max_off = float(sys.argv[3]) if len(sys.argv) > 3 else 12.0
    span = float(sys.argv[4]) if len(sys.argv) > 4 else 0.03
    print(json.dumps(analyse(timeline, y, max_off, span, "path" in sys.argv[3:])))


def analyse(timeline, y, max_off=12.0, span=0.03, with_path=True):
    """Global offset and scale, how sure that is, and (optionally) a start time for every bar."""

    a = normalise(audio_chroma(y))
    tab_len_s = timeline["bars"][-1]["endMs"] / 1000.0
    base = normalise(tab_chroma(timeline, int(tab_len_s / HOP_S) + 2))
    lo, hi = int(-max_off / HOP_S), int(max_off / HOP_S)

    best = None
    surface = []
    for scale in np.arange(1 - span, 1 + span + 1e-9, 0.002):
        # tab time t plays at audio time scale*t: resample the tab's frames onto the audio's grid
        frames = int(base.shape[1] * scale)
        src = np.arange(frames) / scale
        idx = np.clip(src.astype(int), 0, base.shape[1] - 1)
        t = base[:, idx]
        shifts, c = correlate(a, t, lo, hi)
        k = int(np.argmax(c))
        score = float(c[k]) / max(1, min(a.shape[1], t.shape[1]))
        surface.append((scale, score, shifts[k]))
        if best is None or score > best[0]:
            best = (score, float(scale), int(shifts[k]), c, shifts)

    score, scale, shift, c, shifts = best
    # Confidence: how far the peak stands above the other offsets at the best scale (excluding the peak's neighbourhood)
    mask = np.abs(shifts - shift) > int(0.6 / HOP_S)
    others = c[mask]
    z = float((c.max() - others.mean()) / (others.std() + 1e-9))
    # ...and over the other scales at their best offsets
    other_scales = [s for (sc, s, _) in surface if abs(sc - scale) > 0.004]
    scale_gap = float(score - np.mean(other_scales)) if other_scales else 0.0
    # Refine the offset to ~10 ms by parabolic interpolation around the peak
    kk = int(np.argmax(c))
    off_s = shift * HOP_S
    if 0 < kk < len(c) - 1:
        d = c[kk - 1] - 2 * c[kk] + c[kk + 1]
        if d < 0:
            off_s += 0.5 * (c[kk - 1] - c[kk + 1]) / d * HOP_S
    result = {"offsetMs": round(off_s * 1000), "scale": round(scale, 4), "score": round(score, 3), "peakZ": round(z, 1), "scaleGap": round(scale_gap, 3),
              "scaleAtOne": round(float([s for (sc, s, _) in surface if abs(sc - 1.0) < 1e-6][0]), 3)}
    if with_path:
        result["syncPoints"] = warp(timeline, a, base, off_s, scale)
    return result


def warp(timeline, a, t, offset_s, scale):
    """
    Dynamic time warping of the tab's chroma onto the recording's, started from the global fit so it only has to
    correct what a straight line gets wrong. The path is limited to a band round that line (a bar or two either way)
    and to plausible speeds, so it can follow an intro in free time without jumping to a repeated section.
    """
    from librosa.sequence import dtw

    n_t, n_a = t.shape[1], a.shape[1]
    # cost: 1 - cosine similarity (both are unit-length per frame; silent frames cost the same everywhere)
    cost = 1.0 - (t.T @ a)
    # band round the straight line: tab frame i is expected at audio frame offset + scale * i
    expected = (offset_s + scale * np.arange(n_t) * HOP_S) / HOP_S
    band = int(10.0 / HOP_S)  # a generous band: the intro can be several seconds away from the line
    j = np.arange(n_a)[None, :]
    cost = np.where(np.abs(j - expected[:, None]) <= band, cost, 10.0)
    _, wp = dtw(C=cost, step_sizes_sigma=np.array([[1, 1], [1, 2], [2, 1]]), weights_add=np.array([0, 0.3, 0.3]), weights_mul=np.array([1, 1, 1]), subseq=False)
    wp = wp[::-1]  # increasing
    tab_f, aud_f = wp[:, 0].astype(float), wp[:, 1].astype(float)
    # one audio time per tab frame: the median of the audio frames that frame was matched to
    mapped = np.interp(np.arange(n_t), *_per_frame(tab_f, aud_f, n_t))
    # smooth lightly, keep it increasing
    k = 9
    pad = np.pad(mapped, (k // 2, k // 2), mode="edge")
    mapped = np.convolve(pad, np.ones(k) / k, mode="valid")
    mapped = np.maximum.accumulate(mapped)
    points = []
    for bar in timeline["bars"]:
        f = bar["startMs"] / 1000.0 / HOP_S
        audio_s = float(np.interp(f, np.arange(n_t), mapped)) * HOP_S
        points.append({"bar": bar["index"], "ms": int(round(audio_s * 1000))})
    return points


def _per_frame(tab_f, aud_f, n_t):
    xs, ys = [], []
    for f in range(n_t):
        sel = aud_f[tab_f == f]
        if sel.size:
            xs.append(f)
            ys.append(float(np.median(sel)))
    return np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)


if __name__ == "__main__":
    main()
