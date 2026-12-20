import { type Analysis, chordAt } from "./analyze.ts";
import { chordTemplates, type ChordSymbol } from "./chords.ts";
import { segmentAtBar } from "./key.ts";
import { mod12, type Mode } from "./pitch.ts";

/**
 * What a note is doing, in two ways:
 *  - key degree: where it sits in the scale of the key it is in (1 = tonic ... 7)
 *  - chord role: what it is in the chord sounding at that moment (1 = root, 3 = third,
 *    5 = fifth, 7 = seventh, 2 = ninth, 4 = eleventh, 6 = sixth/thirteenth)
 *
 * Both use the same seven numbers, and so the same seven colours. On the tonic chord
 * the two always agree; on every other chord they differ, which is the point.
 */

/** Colours for 1..7 (index 0 is degree 1). */
export const DEGREE_COLORS = ["#db4040", "#de8f15", "#7bbb17", "#23b457", "#09a7c1", "#3978df", "#8156df"];

/** Notes outside the key, or not in the chord. */
export const OUTSIDE_COLOR = "#8a8f98";

const SCALE_STEPS: Record<Mode, number[]> = {
    major: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10], // natural minor
};

/** Scale degree (1-7) of a pitch class in a key, or null when it isn't in the scale. */
export function keyDegree(pc: number, tonic: number, mode: Mode): number | null {
    const index = SCALE_STEPS[mode].indexOf(mod12(pc - tonic));
    return index < 0 ? null : index + 1;
}

// Semitones above the chord root -> which of the seven numbers it plays
const INTERVAL_ROLE = [1, 2, 2, 3, 3, 4, 5, 5, 5, 6, 7, 7];

/** Role (1-7) of a pitch class in a chord, or null when it isn't a note of the chord. */
export function chordRole(pc: number, chord: ChordSymbol): number | null {
    const template = chordTemplates.find((t) => t.suffix === chord.suffix);
    const interval = mod12(pc - chord.root);
    if (!template || !template.tones.includes(interval)) {
        return null;
    }
    // The sixth above the root of a diminished seventh is its (double-flat) seventh
    return chord.suffix === "dim7" && interval === 9 ? 7 : INTERVAL_ROLE[interval];
}

/**
 * How a note departs from the major-scale degree its colour names: 0 none, 1 flat, 2 sharp,
 * 3 double flat. A lime note is a 3rd; flat makes it a minor 3rd. A purple note is a 7th; flat makes it
 * the dominant (b7). A cyan note is a 5th; flat is diminished, sharp is augmented.
 */
export type Alteration = 0 | 1 | 2 | 3;

// Semitones above the chord root -> alteration of the role it plays (b9, b3, b5, #5, b7)
const INTERVAL_ALTERATION: Alteration[] = [0, 1, 0, 1, 0, 0, 1, 0, 2, 0, 1, 0];

/** Alteration of a chord tone; 0 for notes that aren't in the chord. */
export function chordAlteration(pc: number, chord: ChordSymbol): Alteration {
    if (chordRole(pc, chord) === null) {
        return 0;
    }
    const interval = mod12(pc - chord.root);
    return chord.suffix === "dim7" && interval === 9 ? 3 : INTERVAL_ALTERATION[interval];
}

const MAJOR_STEPS = SCALE_STEPS.major;

/** Alteration of a scale degree: the 3rd, 6th and 7th of a minor key are flat against the major scale. */
export function keyAlteration(pc: number, tonic: number, mode: Mode): Alteration {
    const index = SCALE_STEPS[mode].indexOf(mod12(pc - tonic));
    return index >= 0 && SCALE_STEPS[mode][index] < MAJOR_STEPS[index] ? 1 : 0;
}

export interface NoteRoles {
    /** Scale degree in the key section the note falls in; null if outside the scale or no key */
    key: number | null;
    /** Role in the chord sounding then; null if it isn't a chord tone */
    chord: number | null;
    /** Flat/sharp against the major-scale degree, for the key and chord roles above */
    keyAlteration: Alteration;
    chordAlteration: Alteration;
    /** There is a chord to judge against (not a rest, not before the first chord) */
    hasChord: boolean;
}

/** Both roles for a note at a position (bar + ticks into the bar). */
export function rolesAt(analysis: Analysis, bar: number, tickInBar: number, pc: number): NoteRoles {
    const section = segmentAtBar(analysis.key, bar);
    const region = chordAt(analysis, bar, tickInBar);
    const chord = region?.chord ?? null;
    return {
        key: section ? keyDegree(pc, section.tonic, section.mode) : null,
        chord: chord ? chordRole(pc, chord) : null,
        keyAlteration: section ? keyAlteration(pc, section.tonic, section.mode) : 0,
        chordAlteration: chord ? chordAlteration(pc, chord) : 0,
        hasChord: chord !== null,
    };
}
