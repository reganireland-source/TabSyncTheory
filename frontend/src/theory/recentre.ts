import type { KeyAnalysis, KeySegment } from "./key.ts";
import { mod12, type Mode, scalePitchClasses } from "./pitch.ts";

/**
 * Pitch-class profiles cannot always tell which note a stretch of music is centred on. F♯ Dorian (F♯ G♯ A B C♯ D♯ E)
 * has exactly the notes of B major, and a riff on F♯ and A that visits B is much more "F♯ minor" than "B major" to anyone
 * playing it, but the profile sees a B major scale. Chords and bass settle it, because music rests on its tonic.
 *
 * A key replaces the detected one only when it clearly fits the notes better AND the harmony sits on it clearly more,
 * so stretches the profile already reads well are left alone.
 */

/** Share of the notes' weight that lies inside the key's scale */
export function coverage(hist: number[], tonic: number, mode: Mode): number {
    const total = hist.reduce((a, b) => a + b, 0);
    if (total === 0) {
        return 0;
    }
    const inside = scalePitchClasses(tonic, mode).reduce((sum, pc) => sum + hist[pc], 0);
    return inside / total;
}

/** The new key must cover the notes at least this much better (a share of the total) */
const MIN_COVERAGE_GAIN = 0.03;
/** ...and the chords must sit on its tonic at least this much more than on the detected tonic... */
const CLEAR_ROOT_RATIO = 1.25;
/** ...or, when the section opens on its tonic chord, nearly as much (a vamp from the tonic to the chord above it) */
const OPENING_ROOT_RATIO = 0.8;
/** ...and on at least this share of the time, so it is a real centre and not a passing chord */
const MIN_ROOT_SHARE = 0.25;

/** Scales the "home" score of a key into a probability; a judgement call, so kept soft */
const HOME_SCALE = 0.3;

function recentreSegment(seg: KeySegment, hist: number[], roots: number[], openingRoot: number): KeySegment {
    const slices = roots.reduce((a, b) => a + b, 0);
    if (slices === 0) {
        return seg;
    }
    const share = (tonic: number) => roots[tonic] / slices;
    const own = { cover: coverage(hist, seg.tonic, seg.mode), root: share(seg.tonic) };

    let best: { tonic: number; mode: Mode; root: number; cover: number } | null = null;
    for (const mode of ["major", "minor"] as Mode[]) {
        for (let tonic = 0; tonic < 12; tonic++) {
            if (tonic === seg.tonic && mode === seg.mode) {
                continue;
            }
            const cover = coverage(hist, tonic, mode);
            const root = share(tonic);
            const ratio = tonic === openingRoot ? OPENING_ROOT_RATIO : CLEAR_ROOT_RATIO;
            if (cover >= own.cover + MIN_COVERAGE_GAIN && root >= MIN_ROOT_SHARE && root >= own.root * ratio && (!best || root > best.root)) {
                best = { tonic, mode, root, cover };
            }
        }
    }
    if (!best) {
        return seg;
    }
    // Between the two readings of the same notes, how much each is "home": the notes' fit and the chords' rest on it
    const homeScore = (cover: number, root: number) => cover + root;
    const newWeight = Math.exp(homeScore(best.cover, best.root) / HOME_SCALE);
    const oldWeight = Math.exp(homeScore(own.cover, own.root) / HOME_SCALE);
    const pNew = newWeight / (newWeight + oldWeight);
    return {
        ...seg,
        tonic: best.tonic,
        mode: best.mode,
        // The old key becomes the runner-up: it is the other way to hear the same notes
        runnerUp: { tonic: seg.tonic, mode: seg.mode },
        likely: [
            { tonic: best.tonic, mode: best.mode, p: pNew },
            { tonic: seg.tonic, mode: seg.mode, p: 1 - pNew },
        ],
        // A judgement between modes, so not as sure as a plain profile match
        confidence: Math.min(seg.confidence, 0.6),
    };
}

/**
 * @param barHists one pitch-class histogram per bar
 * @param sliceRoots the chord root (0-11) of every half-beat slice in song order, or -1 for none
 * @param barFirstSlice index of each bar's first slice
 * @param barSliceCount number of slices in each bar
 */
export function recentreKey(key: KeyAnalysis, barHists: number[][], sliceRoots: number[], barFirstSlice: number[], barSliceCount: number[]): KeyAnalysis {
    const sumBars = (from: number, to: number) => {
        const hist = new Array(12).fill(0);
        const roots = new Array(12).fill(0);
        let opening = -1; // the first chord in the stretch
        for (let bar = from; bar <= to && bar < barHists.length; bar++) {
            for (let pc = 0; pc < 12; pc++) {
                hist[pc] += barHists[bar][pc];
            }
            for (let i = 0; i < barSliceCount[bar]; i++) {
                const root = sliceRoots[barFirstSlice[bar] + i];
                if (root >= 0) {
                    roots[mod12(root)]++;
                    if (opening < 0) {
                        opening = mod12(root);
                    }
                }
            }
        }
        return { hist, roots, opening };
    };

    let changed = false;
    const segments = key.segments.map((seg) => {
        const { hist, roots, opening } = sumBars(seg.startBar, seg.endBar);
        const next = recentreSegment(seg, hist, roots, opening);
        changed ||= next !== seg;
        return next;
    });
    let overall = key.overall;
    if (overall) {
        const { hist, roots, opening } = sumBars(0, barHists.length - 1);
        const next = recentreSegment(overall, hist, roots, opening);
        changed ||= next !== overall;
        overall = next;
    }
    if (!changed) {
        return key;
    }
    // Two neighbouring sections that are now the same key are one section
    const merged: KeySegment[] = [];
    for (const seg of segments) {
        const last = merged[merged.length - 1];
        if (last && last.tonic === seg.tonic && last.mode === seg.mode) {
            merged[merged.length - 1] = { ...last, endBar: seg.endBar, confidence: Math.min(last.confidence, seg.confidence), crossChecked: last.crossChecked || seg.crossChecked };
        } else {
            merged.push(seg);
        }
    }
    return { ...key, segments: merged, overall };
}
