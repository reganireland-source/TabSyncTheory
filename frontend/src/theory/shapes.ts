import { chordTemplates, type ChordSymbol } from "./chords.ts";
import { type Alteration, chordAlteration, chordRole } from "./roles.ts";
import { mod12 } from "./pitch.ts";

/**
 * Chord shapes on the guitar neck: one ordinary chord chart per chord, and "shell" voicings that use
 * only three adjacent strings in root position and its first and second inversions.
 *
 * Strings are numbered from the lowest (0) to the highest (5), as they read left to right on a chart.
 * Tunings are the open strings' MIDI notes in that same order.
 */

export const STANDARD_TUNING = [40, 45, 50, 55, 59, 64]; // E A D G B E

// ---- Ordinary chord charts ----------------------------------------------------------------

export interface StandardShape {
    /** Per string, low to high: null = not played, 0 = open, n = fret */
    frets: (number | null)[];
    /** Finger 1-4 per string, null for open or unplayed strings */
    fingers: (number | null)[];
    /** A finger laid across several strings at one fret */
    barre: { fret: number; from: number; to: number } | null;
    /** First fret the chart should show */
    base: number;
}

const FRET_REACH = 4; // frets one hand covers
const LAST_START_FRET = 10;
/** The highest fret a shell voicing may use, and how far (in semitones) its top note may be above its bottom. */
const LAST_FRET = 15;
const MAX_SPREAD = 16;

interface Candidate {
    frets: (number | null)[];
    cost: number;
}

function toneClasses(chord: ChordSymbol): number[] {
    const tpl = chordTemplates.find((t) => t.suffix === chord.suffix)!;
    return [...new Set(tpl.tones.map((tone) => mod12(chord.root + tone)))];
}

/** Which finger goes where. Returns null when the shape needs more than four fingers. */
function fingering(frets: (number | null)[]): { fingers: (number | null)[]; barre: StandardShape["barre"] } | null {
    const fretted = frets.map((f, s) => ({ f, s })).filter((x): x is { f: number; s: number } => x.f !== null && x.f > 0);
    const fingers: (number | null)[] = frets.map(() => null);
    if (fretted.length === 0) {
        return { fingers, barre: null };
    }
    const lowest = Math.min(...fretted.map((x) => x.f));
    const atLowest = fretted.filter((x) => x.f === lowest);
    let barre: StandardShape["barre"] = null;
    if (atLowest.length >= 2) {
        const from = atLowest[0].s;
        const to = atLowest[atLowest.length - 1].s;
        // A barre is a finger laid across most of the neck. Two or three neighbouring strings at one fret
        // are just fingers side by side (the A chord), not a barre. And it can't pass over an open or unplayed string.
        const clear = frets.slice(from, to + 1).every((f) => f !== null && f >= lowest);
        if (clear && to - from >= 3) {
            barre = { fret: lowest, from, to };
        }
    }
    let next = 1;
    if (barre) {
        for (const x of atLowest) {
            fingers[x.s] = 1;
        }
        next = 2;
    }
    const rest = fretted.filter((x) => !barre || x.f !== lowest).sort((a, b) => a.f - b.f || a.s - b.s);
    for (const x of rest) {
        if (next > 4) {
            return null;
        }
        fingers[x.s] = next++;
    }
    return { fingers, barre };
}

function cost(frets: (number | null)[], fingers: (number | null)[], barre: StandardShape["barre"], open: number[]): number {
    const sounding = frets.filter((f) => f !== null).length;
    const first = frets.findIndex((f) => f !== null);
    const last = frets.length - 1 - [...frets].reverse().findIndex((f) => f !== null);
    const interiorMutes = frets.slice(first, last + 1).filter((f) => f === null).length;
    const fretted = frets.filter((f): f is number => f !== null && f > 0);
    const opens = frets.filter((f) => f === 0).length;
    const minFret = fretted.length ? Math.min(...fretted) : 0;
    const maxFret = fretted.length ? Math.max(...fretted) : 0;
    const fingersUsed = new Set(fingers.filter((f) => f !== null)).size;
    void open;
    // Open strings belong to open-position chords: low on the neck and not too many fingers. Open strings next to
    // a fret 5 or a fourth finger are awkward shapes, not the way anyone plays the chord.
    const awkwardOpen = opens > 0 && (maxFret > 3 || fingersUsed >= 4) ? 6 : 0;
    return 1.2 * minFret + 5 * interiorMutes + 1.5 * (frets.length - sounding) + 0.9 * fingersUsed + 0.25 * (maxFret - minFret) + (barre ? 1 : 0) - 0.6 * opens + awkwardOpen;
}

const standardCache = new Map<string, StandardShape | null>();

/**
 * The most ordinary way to play a chord: open if there is a good open shape, otherwise a barre.
 * Searched, not tabulated, so every chord in every tuning gets one: all the chord's notes, its root
 * lowest, no gaps, at most four fingers, as low on the neck as it comfortably goes.
 */
export function standardShape(chord: ChordSymbol, open: number[] = STANDARD_TUNING): StandardShape | null {
    const key = `${open.join(",")}|${chord.root}|${chord.suffix}`;
    const cached = standardCache.get(key);
    if (cached !== undefined) {
        return cached;
    }

    const classes = toneClasses(chord);
    const tpl = chordTemplates.find((t) => t.suffix === chord.suffix)!;
    // A chord with four notes can drop its perfect 5th (as every guitarist does); everything else must be there
    const required = (tpl.tones.length >= 4 ? tpl.tones.filter((t) => t !== 7) : tpl.tones).map((t) => mod12(chord.root + t));
    const minSounding = classes.length <= 2 ? 3 : 4;
    const strings = open.length;
    let best: (Candidate & { fingers: (number | null)[]; barre: StandardShape["barre"] }) | null = null;

    for (let start = 1; start <= LAST_START_FRET; start++) {
        // What each string may do in this window: stay silent, ring open, or fret a chord note
        const options: (number | null)[][] = open.map((pitch) => {
            const list: (number | null)[] = [null];
            if (classes.includes(mod12(pitch))) {
                list.push(0);
            }
            for (let f = start; f < start + FRET_REACH; f++) {
                if (classes.includes(mod12(pitch + f))) {
                    list.push(f);
                }
            }
            return list;
        });

        const frets: (number | null)[] = new Array(strings).fill(null);
        const visit = (s: number) => {
            if (s === strings) {
                const sounding = frets.filter((f) => f !== null).length;
                if (sounding < minSounding) {
                    return;
                }
                const lowestString = frets.findIndex((f) => f !== null);
                if (mod12(open[lowestString] + (frets[lowestString] as number)) !== mod12(chord.root)) {
                    return; // the root is the bass
                }
                const heard = new Set(frets.map((f, i) => (f === null ? -1 : mod12(open[i] + f))));
                if (!required.every((c) => heard.has(c))) {
                    return;
                }
                const how = fingering(frets);
                if (!how) {
                    return;
                }
                const c = cost(frets, how.fingers, how.barre, open);
                if (!best || c < best.cost) {
                    best = { frets: [...frets], cost: c, fingers: how.fingers, barre: how.barre };
                }
                return;
            }
            for (const option of options[s]) {
                frets[s] = option;
                visit(s + 1);
            }
            frets[s] = null;
        };
        visit(0);
    }

    let result: StandardShape | null = null;
    if (best) {
        const found = best as Candidate & { fingers: (number | null)[]; barre: StandardShape["barre"] };
        const fretted = found.frets.filter((f): f is number => f !== null && f > 0);
        const top = fretted.length ? Math.max(...fretted) : 0;
        const bottom = fretted.length ? Math.min(...fretted) : 1;
        result = {
            frets: found.frets,
            fingers: found.fingers,
            barre: found.barre,
            // Show from the nut when everything fits in the first four frets, else from the lowest fret used
            base: top <= 4 ? 1 : bottom,
        };
    }
    standardCache.set(key, result);
    return result;
}

// ---- Shell voicings -----------------------------------------------------------------------

export interface ShellVoice {
    /** The string, 0 = lowest */
    string: number;
    fret: number;
    pitchClass: number;
    /** 1-7: which colour the note gets (see roles.ts) */
    role: number | null;
    alteration: Alteration;
}

export interface ShellVoicing {
    /** 0 root position, 1 first inversion, 2 second inversion */
    inversion: 0 | 1 | 2;
    /** Lowest string first */
    voices: ShellVoice[];
    /** First fret the chart should show */
    base: number;
}

export const INVERSION_NAMES = ["Root position", "1st inversion", "2nd inversion"] as const;

/**
 * Three notes that say what the chord is, as semitones above the root, lowest first. Triads give root,
 * 3rd, 5th. Chords with a 7th, 6th or 9th keep the root, the 3rd and that note and drop the 5th (the classic
 * shell). A power chord is root, 5th, octave. Written out, not derived: each is a musical choice.
 */
const SHELL_TONES: Record<string, number[]> = {
    "": [0, 4, 7],
    m: [0, 3, 7],
    "5": [0, 7, 12],
    sus4: [0, 5, 7],
    sus2: [0, 2, 7],
    dim: [0, 3, 6],
    aug: [0, 4, 8],
    "7": [0, 4, 10],
    maj7: [0, 4, 11],
    m7: [0, 3, 10],
    add9: [0, 2, 4], // root, 9th, 3rd: close together on the neck
    madd9: [0, 2, 3],
    "6": [0, 4, 9],
    m6: [0, 3, 9],
    "m7♭5": [0, 6, 10], // the flat 5th is what makes it half-diminished, so it stays
    dim7: [0, 3, 9],
};

export function shellTones(chord: ChordSymbol): number[] {
    return SHELL_TONES[chord.suffix] ?? SHELL_TONES[""];
}

const shellCache = new Map<string, ShellVoicing[]>();

/**
 * Root position, first and second inversion on three adjacent strings, each as low on the neck as it
 * will go (open strings allowed) and within reach of one hand.
 * @param lowestString the lowest of the three strings (2 = D-G-B in standard tuning)
 */
export function shellVoicings(chord: ChordSymbol, open: number[] = STANDARD_TUNING, lowestString = 2): ShellVoicing[] {
    const key = `${open.join(",")}|${lowestString}|${chord.root}|${chord.suffix}`;
    const cached = shellCache.get(key);
    if (cached) {
        return cached;
    }

    const tones = shellTones(chord).map((t) => mod12(chord.root + t));
    // For a power chord the root is doubled, so its inversions are the same notes in another order
    // A power chord has two different notes: root-5th-root, and the 5th in the bass (5th-root-5th)
    const orders: number[][] = chord.suffix === "5" ? [[0, 1, 2], [1, 2, 1]] : [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
    const strings = [lowestString, lowestString + 1, lowestString + 2];
    const out: ShellVoicing[] = [];

    orders.forEach((order, inversion) => {
        const wanted = order.map((i) => tones[i]);
        // The lowest note at the lowest fret that works. Each note above it can be any octave that keeps the three
        // within one hand's reach; a close cluster like C-D-Eb needs that, the nearest octave isn't always playable.
        for (let first = 0; first <= LAST_FRET; first++) {
            if (mod12(open[strings[0]] + first) !== wanted[0]) {
                continue;
            }
            const p1 = open[strings[0]] + first;
            let best: { frets: number[]; score: number } | null = null;
            for (let f2 = 0; f2 <= LAST_FRET; f2++) {
                const p2 = open[strings[1]] + f2;
                if (mod12(p2) !== wanted[1] || p2 <= p1) {
                    continue;
                }
                for (let f3 = 0; f3 <= LAST_FRET; f3++) {
                    const p3 = open[strings[2]] + f3;
                    if (mod12(p3) !== wanted[2] || p3 <= p2 || p3 - p1 > MAX_SPREAD) {
                        continue;
                    }
                    const fretted = [first, f2, f3].filter((f) => f > 0);
                    const span = fretted.length ? Math.max(...fretted) - Math.min(...fretted) : 0;
                    if (span > FRET_REACH) {
                        continue;
                    }
                    const score = span * 100 + first + f2 + f3;
                    if (!best || score < best.score) {
                        best = { frets: [first, f2, f3], score };
                    }
                }
            }
            if (!best) {
                continue;
            }
            const fretted = best.frets.filter((f) => f > 0);
            out.push({
                inversion: inversion as 0 | 1 | 2,
                voices: best.frets.map((fret, v) => {
                    const pitchClass = mod12(open[strings[v]] + fret);
                    return {
                        string: strings[v],
                        fret,
                        pitchClass,
                        role: chordRole(pitchClass, chord),
                        alteration: chordAlteration(pitchClass, chord),
                    };
                }),
                // Start the chart at the nut only for an open-position voicing. Anything else is drawn from its own
                // lowest fret and the fret number is shown: a shell voicing at frets 4-4-4 must not look like an open chord.
                base: fretted.length === 0 || (best.frets.includes(0) && Math.max(...fretted) <= 4) ? 1 : Math.min(...fretted),
            });
            break;
        }
    });

    shellCache.set(key, out);
    return out;
}

/** How far up the neck a voicing sits: its lowest fretted fret, or 0 when every note is an open string. */
export function shellPosition(v: ShellVoicing): number {
    const fretted = v.voices.map((x) => x.fret).filter((f) => f > 0);
    return fretted.length ? Math.min(...fretted) : 0;
}

/** Voicings from the nut up the neck. Ones at the same place keep root, 1st, 2nd inversion order. */
export function byPosition(voicings: ShellVoicing[]): ShellVoicing[] {
    return [...voicings].sort((a, b) => shellPosition(a) - shellPosition(b) || a.inversion - b.inversion);
}

/** Names of the strings in a set, lowest first: "D G B". */
export function stringSetName(open: number[], lowestString: number, names: string[]): string {
    return [0, 1, 2].map((i) => names[mod12(open[lowestString + i])]).join(" ");
}
