import { mod12, type Mode } from "./pitch.ts";

/**
 * Key detection. Each bar is scored against all 24 major/minor keys with the
 * Krumhansl-Kessler key profiles, using a window of bars around it so a single
 * odd bar doesn't flip the answer. The best path through the song is then found
 * with a penalty for every key change, so a song only "modulates" when the
 * evidence is sustained, and short wanders are absorbed.
 *
 * Cross-check: a guitar solo or a sung melody is mostly passing notes and says
 * little about the key. When the whole mix leaves a stretch unclear, the backing
 * parts (bass, keys, strings, rhythm guitar), if the caller supplies them, get an
 * equal vote on it. Clear stretches are never second-guessed.
 */

// Krumhansl & Kessler (1982) probe-tone profiles, tonic first
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export interface KeyScore {
    tonic: number;
    mode: Mode;
    /** Correlation with the key's profile, -1..1 */
    score: number;
}

export interface LikelyKey {
    tonic: number;
    mode: Mode;
    p: number;
}

export interface KeySegment {
    /** First and last bar (0-based, inclusive) */
    startBar: number;
    endBar: number;
    tonic: number;
    mode: Mode;
    /** 0..1: how clearly this key beats the next-best one over the segment */
    confidence: number;
    /** The next-best key, often the relative major/minor */
    runnerUp: { tonic: number; mode: Mode };
    /** The two most likely keys with a rough probability each (0..1, best first); the first is this segment's key */
    likely: LikelyKey[];
    /** This section is the relative major/minor of the one before: same notes, different centre */
    relativeOfPrevious: boolean;
    /** The whole mix was unclear here, so the backing parts were consulted too */
    crossChecked: boolean;
}

export interface KeyAnalysis {
    /** Best single key for the whole song */
    overall: KeySegment | null;
    /** Key sections in order; one entry when the song stays in one key */
    segments: KeySegment[];
    /** The song really changes key (a different set of notes), not just between relative major/minor */
    modulates: boolean;
}

export interface KeyOptions {
    /** Bars either side of a bar that are included when scoring it */
    windowRadius: number;
    /** Cost of changing key, in correlation units (best keys score about 0.7-0.9) */
    switchPenalty: number;
    /** A key section shorter than this is merged into its neighbour */
    minSegmentBars: number;
    /** The best key must lead the runner-up by this much (correlation) to count as clear without a cross-check */
    lowConfidenceMargin: number;
}

export const defaultKeyOptions: KeyOptions = {
    windowRadius: 3,
    switchPenalty: 0.45,
    minSegmentBars: 6,
    lowConfidenceMargin: 0.08,
};

/** Relative major/minor share all their notes, so telling them apart is shaky: switching costs extra. */
const RELATIVE_SWITCH_FACTOR = 1.6;

/** Correlation points that make a key e times as likely: a 0.2 lead over the runner-up comes out near 96% */
const PROBABILITY_SCALE = 0.06;

/** Rough probability of each key from its profile correlation (a softmax over all 24), best first. */
function likelyKeys(ranked: KeyScore[]): LikelyKey[] {
    const top = ranked[0].score;
    const weights = ranked.map((k) => Math.exp((k.score - top) / PROBABILITY_SCALE));
    const total = weights.reduce((a, b) => a + b, 0);
    return ranked.slice(0, 2).map((k, i) => ({ tonic: k.tonic, mode: k.mode, p: weights[i] / total }));
}

function areRelative(a: { tonic: number; mode: Mode }, b: { tonic: number; mode: Mode }): boolean {
    if (a.mode === b.mode) {
        return false;
    }
    const major = a.mode === "major" ? a : b;
    const minor = a.mode === "major" ? b : a;
    return mod12(major.tonic + 9) === minor.tonic;
}

/** Same set of notes: the same key, or relative major/minor. */
function sameScale(a: { tonic: number; mode: Mode }, b: { tonic: number; mode: Mode }): boolean {
    return (a.tonic === b.tonic && a.mode === b.mode) || areRelative(a, b);
}

function pearson(a: number[], b: number[]): number {
    const n = a.length;
    let meanA = 0;
    let meanB = 0;
    for (let i = 0; i < n; i++) {
        meanA += a[i];
        meanB += b[i];
    }
    meanA /= n;
    meanB /= n;
    let cov = 0;
    let varA = 0;
    let varB = 0;
    for (let i = 0; i < n; i++) {
        const da = a[i] - meanA;
        const db = b[i] - meanB;
        cov += da * db;
        varA += da * da;
        varB += db * db;
    }
    return varA === 0 || varB === 0 ? 0 : cov / Math.sqrt(varA * varB);
}

// Index k = mode * 12 + tonic; profile rotated so the tonic lines up with pitch class `tonic`
const KEY_PROFILES: number[][] = [MAJOR_PROFILE, MINOR_PROFILE].flatMap((profile) =>
    Array.from({ length: 12 }, (_, tonic) => Array.from({ length: 12 }, (_, pc) => profile[mod12(pc - tonic)]))
);

function keyFromIndex(k: number): { tonic: number; mode: Mode } {
    return { tonic: k % 12, mode: k < 12 ? "major" : "minor" };
}

/** Score a pitch-class histogram against all 24 keys, best first. */
export function scoreKeys(histogram: number[]): KeyScore[] {
    return KEY_PROFILES.map((profile, k) => ({ ...keyFromIndex(k), score: pearson(histogram, profile) }))
        .sort((a, b) => b.score - a.score);
}

function sum(hist: number[][]): number[] {
    const total = new Array(12).fill(0);
    for (const h of hist) {
        for (let pc = 0; pc < 12; pc++) {
            total[pc] += h[pc];
        }
    }
    return total;
}

function hasNotes(hist: number[]): boolean {
    return hist.some((w) => w > 0);
}

function correlations(hist: number[]): number[] {
    return KEY_PROFILES.map((profile) => pearson(hist, profile));
}

/** Lead of the best key over the second best. */
function margin(scores: number[]): number {
    const sorted = [...scores].sort((a, b) => b - a);
    return sorted[0] - sorted[1];
}

/**
 * Correlation with all 24 keys for a stretch of music. If the mix on its own is
 * unclear and backing parts are given, average in what they say.
 */
function crossCheckedScores(hist: number[], backing: number[] | undefined, lowMargin: number): { scores: number[]; crossChecked: boolean } {
    const scores = correlations(hist);
    if (backing && hasNotes(backing) && margin(scores) < lowMargin) {
        const second = correlations(backing);
        return { scores: scores.map((score, k) => (score + second[k]) / 2), crossChecked: true };
    }
    return { scores, crossChecked: false };
}

interface Evidence {
    barHists: number[][];
    /** Same shape as barHists, from the backing parts only */
    backingHists?: number[][];
    lowMargin: number;
}

function segmentFor(evidence: Evidence, startBar: number, endBar: number): KeySegment {
    const hist = sum(evidence.barHists.slice(startBar, endBar + 1));
    const backing = evidence.backingHists && sum(evidence.backingHists.slice(startBar, endBar + 1));
    const { scores, crossChecked } = crossCheckedScores(hist, backing, evidence.lowMargin);
    const ranked = scores.map((score, k) => ({ ...keyFromIndex(k), score })).sort((a, b) => b.score - a.score);
    const [best, second] = ranked;
    return {
        startBar,
        endBar,
        tonic: best.tonic,
        mode: best.mode,
        // A 0.2 lead over the runner-up is a clear call
        confidence: Math.min(1, Math.max(0, (best.score - second.score) / 0.2)),
        runnerUp: { tonic: second.tonic, mode: second.mode },
        likely: likelyKeys(ranked),
        relativeOfPrevious: false,
        crossChecked,
    };
}

/**
 * @param barHists one pitch-class histogram (12 weights) per bar
 * @param backingHists the same, counting only backing parts; enables the cross-check
 */
export function analyzeKeys(barHists: number[][], options: Partial<KeyOptions> = {}, backingHists?: number[][]): KeyAnalysis {
    const opts = { ...defaultKeyOptions, ...options };
    const evidence: Evidence = { barHists, backingHists, lowMargin: opts.lowConfidenceMargin };
    const bars = barHists.length;
    if (bars === 0 || !barHists.some(hasNotes)) {
        return { overall: null, segments: [], modulates: false };
    }

    // Emission: how well each key fits the window around each bar. A silent window
    // fits every key equally, so the path just carries on through it.
    const emission: number[][] = [];
    for (let bar = 0; bar < bars; bar++) {
        const from = Math.max(0, bar - opts.windowRadius);
        const to = Math.min(bars - 1, bar + opts.windowRadius);
        const window = sum(barHists.slice(from, to + 1));
        const backing = backingHists && sum(backingHists.slice(from, to + 1));
        emission.push(hasNotes(window) ? crossCheckedScores(window, backing, opts.lowConfidenceMargin).scores : new Array(24).fill(0));
    }

    // Viterbi over the 24 keys; changing key costs more between relative keys than between others
    const switchCost = (from: number, to: number) => {
        if (from === to) {
            return 0;
        }
        return opts.switchPenalty * (areRelative(keyFromIndex(from), keyFromIndex(to)) ? RELATIVE_SWITCH_FACTOR : 1);
    };
    let best = emission[0].slice();
    const back: number[][] = [];
    for (let bar = 1; bar < bars; bar++) {
        const next: number[] = [];
        const from: number[] = [];
        for (let k = 0; k < 24; k++) {
            let bestScore = -Infinity;
            let bestFrom = k;
            for (let prev = 0; prev < 24; prev++) {
                const candidate = best[prev] - switchCost(prev, k);
                if (candidate > bestScore) {
                    bestScore = candidate;
                    bestFrom = prev;
                }
            }
            next.push(bestScore + emission[bar][k]);
            from.push(bestFrom);
        }
        best = next;
        back.push(from);
    }
    const path = new Array<number>(bars);
    path[bars - 1] = best.indexOf(Math.max(...best));
    for (let bar = bars - 1; bar > 0; bar--) {
        path[bar - 1] = back[bar - 1][path[bar]];
    }

    // Runs of the same key -> sections
    let runs: { start: number; end: number; key: number }[] = [];
    for (let bar = 0; bar < bars; bar++) {
        const last = runs[runs.length - 1];
        if (last && last.key === path[bar]) {
            last.end = bar;
        } else {
            runs.push({ start: bar, end: bar, key: path[bar] });
        }
    }

    // Absorb sections that are too short to be a real key change into the neighbour that fits them better
    const fit = (run: { start: number; end: number }, key: number) => {
        const hist = sum(barHists.slice(run.start, run.end + 1));
        return hasNotes(hist) ? pearson(hist, KEY_PROFILES[key]) : 0;
    };
    let merged = true;
    while (merged && runs.length > 1) {
        merged = false;
        const shortest = runs.reduce((a, b) => (b.end - b.start < a.end - a.start ? b : a));
        if (shortest.end - shortest.start + 1 >= opts.minSegmentBars) {
            break;
        }
        const i = runs.indexOf(shortest);
        const prev = runs[i - 1];
        const next = runs[i + 1];
        const intoPrev = prev && (!next || fit(shortest, prev.key) >= fit(shortest, next.key));
        const target = intoPrev ? prev : next;
        target.start = Math.min(target.start, shortest.start);
        target.end = Math.max(target.end, shortest.end);
        runs.splice(i, 1);
        // Neighbours that now share a key become one section
        runs = runs.reduce<typeof runs>((acc, run) => {
            const last = acc[acc.length - 1];
            if (last && last.key === run.key) {
                last.end = run.end;
            } else {
                acc.push(run);
            }
            return acc;
        }, []);
        merged = true;
    }

    // Leading/trailing silence belongs to the first/last section
    runs[0].start = 0;
    runs[runs.length - 1].end = bars - 1;

    // The smoothing window blurs where one key ends and the next begins; settle each border on the bar
    // that best splits the notes into the two keys, looking at single bars.
    const barFit = (bar: number, key: number) => (hasNotes(barHists[bar]) ? pearson(barHists[bar], KEY_PROFILES[key]) : 0);
    for (let i = 1; i < runs.length; i++) {
        const left = runs[i - 1];
        const right = runs[i];
        const lo = Math.max(left.start + 1, right.start - opts.windowRadius);
        const hi = Math.min(right.end, right.start + opts.windowRadius);
        let bestBorder = right.start;
        let bestGain = -Infinity;
        for (let border = lo; border <= hi; border++) {
            let gain = 0;
            for (let bar = lo - 1; bar < border; bar++) {
                gain += barFit(bar, left.key);
            }
            for (let bar = border; bar <= hi; bar++) {
                gain += barFit(bar, right.key);
            }
            if (gain > bestGain) {
                bestGain = gain;
                bestBorder = border;
            }
        }
        left.end = bestBorder - 1;
        right.start = bestBorder;
    }

    // The section's own best key, from all of its notes, is the label; the path only drew the borders.
    // Two neighbours can end up with the same label, and then they are one section.
    const segments = runs.map((run) => segmentFor(evidence, run.start, run.end));
    for (let i = 1; i < segments.length; ) {
        if (segments[i - 1].tonic === segments[i].tonic && segments[i - 1].mode === segments[i].mode) {
            segments.splice(i - 1, 2, segmentFor(evidence, segments[i - 1].startBar, segments[i].endBar));
        } else {
            i++;
        }
    }

    for (let i = 1; i < segments.length; i++) {
        segments[i].relativeOfPrevious = areRelative(segments[i - 1], segments[i]);
    }
    return {
        overall: segmentFor(evidence, 0, bars - 1),
        segments,
        modulates: segments.some((s) => !sameScale(s, segments[0])),
    };
}

/** The key section a bar falls in. */
export function segmentAtBar(analysis: KeyAnalysis, bar: number): KeySegment | null {
    return analysis.segments.find((s) => bar >= s.startBar && bar <= s.endBar) ?? analysis.segments[0] ?? null;
}
