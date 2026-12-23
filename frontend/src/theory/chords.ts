import { keyUsesFlats, mod12, type Mode, pcName, scalePitchClasses } from "./pitch.ts";

/**
 * Chord detection by template matching on the notes sounding in each beat, then
 * smoothing over the song so a chord holds until the evidence really changes.
 * Power chords (root + fifth) are first-class because guitar tabs are full of them.
 */

interface ChordTemplate {
    /** Written after the root: "" "m" "7" ... */
    suffix: string;
    /** Semitones above the root */
    tones: number[];
    /**
     * The tones that go beyond a plain triad (the 7th, 9th, 6th). They only count when they are
     * clearly there: a passing note in a run must not turn a triad into an add9.
     */
    ext: number[];
    /** Small tie-break against more exotic chords */
    prior: number;
    /** Lower-case numeral, for roman-numeral display */
    minorLike: boolean;
}

export const chordTemplates: ChordTemplate[] = [
    { suffix: "", tones: [0, 4, 7], ext: [], prior: 0, minorLike: false },
    { suffix: "m", tones: [0, 3, 7], ext: [], prior: 0, minorLike: true },
    { suffix: "5", tones: [0, 7], ext: [], prior: 0, minorLike: false },
    { suffix: "7", tones: [0, 4, 7, 10], ext: [10], prior: -0.05, minorLike: false },
    { suffix: "maj7", tones: [0, 4, 7, 11], ext: [11], prior: -0.05, minorLike: false },
    { suffix: "m7", tones: [0, 3, 7, 10], ext: [10], prior: -0.05, minorLike: true },
    { suffix: "sus4", tones: [0, 5, 7], ext: [], prior: -0.03, minorLike: false },
    { suffix: "sus2", tones: [0, 2, 7], ext: [], prior: -0.03, minorLike: false },
    { suffix: "add9", tones: [0, 2, 4, 7], ext: [2], prior: -0.06, minorLike: false },
    { suffix: "madd9", tones: [0, 2, 3, 7], ext: [2], prior: -0.06, minorLike: true },
    { suffix: "6", tones: [0, 4, 7, 9], ext: [9], prior: -0.06, minorLike: false },
    { suffix: "m6", tones: [0, 3, 7, 9], ext: [9], prior: -0.06, minorLike: true },
    { suffix: "dim", tones: [0, 3, 6], ext: [], prior: -0.05, minorLike: true },
    { suffix: "m7♭5", tones: [0, 3, 6, 10], ext: [10], prior: -0.06, minorLike: true },
    { suffix: "dim7", tones: [0, 3, 6, 9], ext: [9], prior: -0.07, minorLike: true },
    { suffix: "aug", tones: [0, 4, 8], ext: [], prior: -0.06, minorLike: false },
];

/** Notes sounding in one slice (usually a beat) of the song. */
export interface Slice {
    /** Sounding time per pitch class, any unit */
    weights: number[];
    /** Pitch class of the lowest note, or -1 */
    bass: number;
    /** 0..1: how much of the bass activity sat on that note (1 when it is a single slice). Default 1. */
    bassShare?: number;
    /** The bass note came from a bass part (not just the lowest note of whatever was playing): it is the root */
    bassFromPart?: boolean;
}

export interface ChordSymbol {
    root: number;
    suffix: string;
    /** Lowest pitch class when it is a chord tone other than the root, else -1 */
    slashBass: number;
}

/** A pitch class counts as "present" above this share of a slice's total weight. */
const PRESENT = 0.18;
/** An extension tone (7th, 9th, 6th) has to be this prominent for its chord to be considered at all. */
const EXT_PRESENT = 0.2;
/** The root has to be at least this prominent (or in the bass) for a chord to be named after it. */
const ROOT_PRESENT = 0.08;

const STATES = chordTemplates.flatMap((_, t) => Array.from({ length: 12 }, (_, root) => ({ t, root })));

/** 0..~1: how well one chord explains a slice. */
function fitScore(slice: Slice, total: number, root: number, tpl: ChordTemplate): number {
    let inside = 0;
    let present = 0;
    let extMissing = 0;
    for (const tone of tpl.tones) {
        const w = slice.weights[mod12(root + tone)];
        inside += w;
        if (w >= PRESENT * total) {
            present++;
        }
        if (tpl.ext.includes(tone) && w < EXT_PRESENT * total) {
            extMissing++;
        }
    }
    const fit = inside / total; // how much of the sound is chord tones
    const completeness = present / tpl.tones.length; // how much of the chord is actually played
    let score = fit * (0.55 + 0.45 * completeness) + tpl.prior;
    if (extMissing > 0) {
        score -= 0.3; // an extension that isn't clearly there rules the chord out
    }
    // A chord whose root nobody plays (A6 from C#, E, F#) is a reading of someone else's chord
    if (slice.weights[root] < ROOT_PRESENT * total && slice.bass !== root) {
        score -= 0.25;
    }
    // The bass only speaks for the chord when it stays on one note
    // A bass that alternates between two notes (F# A F# A under an A chord) has no one root to offer, so it must
    // clearly stay on one note before it counts. A bass part's note decides the root; a guitar's lowest note only hints.
    if (slice.bass >= 0 && (slice.bassShare ?? 1) >= (slice.bassFromPart ? 0.65 : 0.5)) {
        const bonus = slice.bassFromPart ? 0.1 : 0.04;
        const penalty = slice.bassFromPart ? 0.05 : 0.02;
        if (slice.bass === root) {
            score += bonus;
        } else if (!tpl.tones.some((tone) => mod12(root + tone) === slice.bass)) {
            score -= penalty;
        }
    }
    return score;
}

/** How well one particular chord explains a stretch of music (the same measure bestChord ranks by, without bonuses). */
export function chordFit(slice: Slice, chord: ChordSymbol): number {
    const total = slice.weights.reduce((a, b) => a + b, 0);
    const t = chordTemplates.findIndex((tpl) => tpl.suffix === chord.suffix);
    return total <= SILENT || t < 0 ? 0 : fitScore(slice, total, chord.root, chordTemplates[t]);
}

export interface ChordGuess {
    chord: ChordSymbol;
    /** How well the chord explains the notes (without any bonus for matching the previous chord) */
    fit: number;
    /** Lead over the best chord with a different root or type */
    margin: number;
    /** Number of distinct pitch classes that are really present (a single note proves little) */
    pitchClasses: number;
}

/** Staying on the previous chord is worth this much when judging a new stretch. */
const CONTINUITY = 0.05;
/** Continuity and key bonuses only apply to chords whose fit is within this of the best fit */
const TIE_BREAK = 0.06;

/**
 * The single best chord for a stretch of music (a bar, half a bar), or null when it is silent.
 * `previous` makes the chord before it a little more likely, so a chart doesn't change chord
 * on a coin toss.
 */
/**
 * When two readings explain the notes about equally (E6 and C#m7 are the same four notes), the key
 * breaks the tie: the tonic, the 4th and the 5th are likelier roots, and chords made only of the key's
 * own notes are likelier than ones that borrow.
 */
function keyBonus(root: number, tpl: ChordTemplate, key: { tonic: number; mode: Mode } | null): number {
    if (!key) {
        return 0;
    }
    const degree = mod12(root - key.tonic);
    const rootBonus = degree === 0 ? 0.04 : degree === 5 || degree === 7 ? 0.025 : 0;
    const scale = new Set(scalePitchClasses(key.tonic, key.mode));
    return rootBonus + (tpl.tones.every((tone) => scale.has(mod12(root + tone))) ? 0.02 : 0);
}

export function bestChord(slice: Slice, previous: ChordSymbol | null = null, key: { tonic: number; mode: Mode } | null = null): ChordGuess | null {
    const total = slice.weights.reduce((a, b) => a + b, 0);
    if (total <= SILENT) {
        return null;
    }
    const fits = STATES.map(({ t, root }) => fitScore(slice, total, root, chordTemplates[t]));
    const topFit = Math.max(...fits);
    let best = { state: 0, ranked: -Infinity, fit: -Infinity };
    let runnerUp = -Infinity;
    for (let s = 0; s < STATES.length; s++) {
        const { t, root } = STATES[s];
        const fit = fits[s];
        const same = previous !== null && previous.root === root && previous.suffix === chordTemplates[t].suffix;
        // Staying put and fitting the key only break ties: they cannot lift a chord past one that explains the notes clearly better
        const bonus = fit >= topFit - TIE_BREAK ? (same ? CONTINUITY : 0) + keyBonus(root, chordTemplates[t], key) : 0;
        const ranked = fit + bonus;
        if (ranked > best.ranked) {
            runnerUp = Math.max(runnerUp, best.ranked);
            best = { state: s, ranked, fit };
        } else {
            runnerUp = Math.max(runnerUp, ranked);
        }
    }
    const { t, root } = STATES[best.state];
    const tpl = chordTemplates[t];
    // Slash chord: the bass stays on a chord tone that is not the root, through most of the stretch
    const bassIsChordTone = slice.bass >= 0 && tpl.tones.some((tone) => mod12(root + tone) === slice.bass);
    const slashBass = bassIsChordTone && slice.bass !== root && tpl.suffix !== "5" && (slice.bassShare ?? 1) >= 0.6 && slice.weights[slice.bass] >= 0.25 * total ? slice.bass : -1;
    return {
        chord: { root, suffix: tpl.suffix, slashBass },
        fit: best.fit,
        margin: best.ranked - runnerUp,
        pitchClasses: slice.weights.filter((w) => w >= PRESENT * total).length,
    };
}

export interface ChordSlice {
    /** Index into the slices this came from */
    slice: number;
    chord: ChordSymbol | null;
    /** 0..1: lead over the best chord with a different root or type */
    confidence: number;
}

/** Cost of changing chord between slices, in fit-score units. */
const CHANGE_COST = 0.18;
/** A slice with less sound than this is a rest. */
const SILENT = 1e-6;

/**
 * One chord (or null for a rest) per slice. A slice with little to go on, like a
 * single arpeggio note, keeps the chord before it instead of guessing.
 */
export function detectChords(slices: Slice[]): ChordSlice[] {
    const totals = slices.map((s) => s.weights.reduce((a, b) => a + b, 0));
    const sounding = slices.map((_, i) => i).filter((i) => totals[i] > SILENT);

    // fit[n][state] for the sounding slices only
    const fits = sounding.map((i) => STATES.map(({ t, root }) => fitScore(slices[i], totals[i], root, chordTemplates[t])));

    // Viterbi with a flat change cost
    const path: number[] = new Array(sounding.length);
    if (sounding.length > 0) {
        let best = fits[0].slice();
        const back: number[][] = [];
        for (let n = 1; n < sounding.length; n++) {
            const bestPrev = best.indexOf(Math.max(...best));
            const from: number[] = [];
            const next = STATES.map((_, s) => {
                const move = best[bestPrev] - CHANGE_COST;
                if (best[s] >= move) {
                    from.push(s);
                    return best[s] + fits[n][s];
                }
                from.push(bestPrev);
                return move + fits[n][s];
            });
            best = next;
            back.push(from);
        }
        path[sounding.length - 1] = best.indexOf(Math.max(...best));
        for (let n = sounding.length - 1; n > 0; n--) {
            path[n - 1] = back[n - 1][path[n]];
        }
    }

    const result: ChordSlice[] = slices.map((_, slice) => ({ slice, chord: null, confidence: 0 }));
    sounding.forEach((sliceIndex, n) => {
        const { t, root } = STATES[path[n]];
        const slice = slices[sliceIndex];
        const tpl = chordTemplates[t];
        const scores = fits[n];

        // Slash chord: the lowest note is a chord tone that isn't the root
        const isChordTone = slice.bass >= 0 && tpl.tones.some((tone) => mod12(root + tone) === slice.bass);
        const slashBass = isChordTone && slice.bass !== root && slice.weights[slice.bass] >= 0.25 * totals[sliceIndex] ? slice.bass : -1;

        const chosen = scores[path[n]];
        let runnerUp = -Infinity;
        for (let s = 0; s < STATES.length; s++) {
            if (STATES[s].root !== root || STATES[s].t !== t) {
                runnerUp = Math.max(runnerUp, scores[s]);
            }
        }
        result[sliceIndex] = {
            slice: sliceIndex,
            chord: { root, suffix: tpl.suffix, slashBass },
            confidence: Math.min(1, Math.max(0, (chosen - runnerUp) / 0.15)),
        };
    });
    return result;
}

export function chordName(chord: ChordSymbol, flats: boolean): string {
    const base = pcName(chord.root, flats) + chord.suffix;
    return chord.slashBass >= 0 ? `${base}/${pcName(chord.slashBass, flats)}` : base;
}

export function sameChord(a: ChordSymbol | null, b: ChordSymbol | null): boolean {
    return a === b || (!!a && !!b && a.root === b.root && a.suffix === b.suffix && a.slashBass === b.slashBass);
}

const ROMAN = ["I", "♭II", "II", "♭III", "III", "IV", "♭V", "V", "♭VI", "VI", "♭VII", "VII"];

/** Roman numeral of a chord in a key: "I", "vi", "♭VII", "V7", "iv". Case shows major or minor. */
export function romanNumeral(chord: ChordSymbol, keyTonic: number, _mode: Mode): string {
    const tpl = chordTemplates.find((t) => t.suffix === chord.suffix)!;
    const base = ROMAN[mod12(chord.root - keyTonic)];
    const numeral = tpl.minorLike ? base.toLowerCase() : base;
    // Quality marks that the case doesn't already say
    const rest = chord.suffix === "m" ? "" : chord.suffix === "m7" ? "7" : chord.suffix === "madd9" ? "add9" : chord.suffix === "m6" ? "6" : chord.suffix === "dim" ? "°" : chord.suffix === "aug" ? "+" : chord.suffix;
    return numeral + rest;
}

/** Whether every note of the chord is in the key's scale. */
export function isDiatonic(chord: ChordSymbol, keyTonic: number, mode: Mode): boolean {
    const tpl = chordTemplates.find((t) => t.suffix === chord.suffix)!;
    const scale = new Set(scalePitchClasses(keyTonic, mode));
    return tpl.tones.every((tone) => scale.has(mod12(chord.root + tone)));
}

export function chordUsesFlats(keyTonic: number, mode: Mode): boolean {
    return keyUsesFlats(keyTonic, mode);
}
