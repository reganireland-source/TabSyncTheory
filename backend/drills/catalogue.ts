/**
 * The Drill Dog catalogue: standard, well-worn technique exercises, each generated as alphaTex (see docs/DRILL_DOG.md).
 * Every drill is written at 100 BPM so the player's Speed % reads as the BPM, in standard tuning, on one clean guitar.
 */
import type { DrillCategory } from "../zod.ts";

export interface DrillDef {
    slug: string;
    title: string;
    category: DrillCategory;
    /** What it trains, in a line */
    summary: string;
    /** How to play it */
    how: string;
    startBpm: number;
    loops: number;
    /** alphaTex of the whole file */
    tex: string;
}

// Strings are numbered as on a tab: 1 = high e ... 6 = low E
const OPEN_MIDI: Record<number, number> = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };

interface Note {
    s: number;
    f: number;
    accent?: boolean;
}
/** One beat of the drill: notes sounding together (a chord), or a rest when empty */
type Beat = Note[];

const n = (s: number, f: number, accent = false): Note => ({ s, f, accent });
const REST: Beat = [];

/** The note for a pitch on a given string */
const onString = (midi: number, s: number): Note => n(s, midi - OPEN_MIDI[s]);

/** alphaTex for a set of beats, `perBar` beats to a bar, at one note value (16 = sixteenths, 8 = eighths, 4 = quarters) */
function bars(beats: Beat[], value: 16 | 8 | 4, perBar: number, triplets = false): string {
    const out: string[] = [];
    for (let i = 0; i < beats.length; i += perBar) {
        const chunk = beats.slice(i, i + perBar).map((beat) => {
            if (beat.length === 0) {
                return "r";
            }
            const tuplet = triplets ? " {tu 3}" : "";
            if (beat.length === 1) {
                const x = beat[0];
                return `${x.f}.${x.s}${x.accent ? "{ac}" : ""}${tuplet}`;
            }
            return `(${beat.map((x) => `${x.f}.${x.s}`).join(" ")})`;
        });
        out.push(`:${value} ${chunk.join(" ")} |`);
    }
    return out.join("\n");
}

/** Repeat a sequence until it fills whole bars */
function fill<T>(items: T[], perBar: number): T[] {
    let out = [...items];
    while (out.length % perBar !== 0) {
        out = out.concat(items);
    }
    return out;
}

function file(title: string, body: string): string {
    return `\\title "${title}"
\\artist "Drill Dog"
\\tempo 100
\\track "Guitar"
\\staff {tabs}
\\instrument 27
\\ts 4 4
${body}
`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Picking

/** Four fretted notes across the strings: the chromatic exercise in any finger order, up the strings and back down */
function chromatic(order: number[], first = 5): Beat[] {
    const up: Beat[] = [];
    for (const s of [6, 5, 4, 3, 2, 1]) {
        up.push(...order.map((o) => [n(s, first + o)]));
    }
    const down: Beat[] = [];
    for (const s of [1, 2, 3, 4, 5, 6]) {
        down.push(...[...order].reverse().map((o) => [n(s, first + o)]));
    }
    return [...up, ...down];
}

const chromaticDrill = (slug: string, title: string, order: number[], fingers: string, category: DrillCategory, how: string): DrillDef => ({
    slug,
    title,
    category,
    summary: `Chromatic ${fingers}, all six strings, up and back`,
    how,
    startBpm: 60,
    loops: 4,
    tex: file(title, bars(chromatic(order), 16, 16)),
});

function singleStringBursts(): Beat[] {
    const run = (count: number, perBar = 16): Beat[] => {
        const notes: Beat[] = [];
        for (let i = 0; i < count; i++) {
            notes.push([n(2, 5 + (i % 4))]);
        }
        // Stop on the next downbeat: rest out the beat the burst ends in, then the bar
        const beatsUsed = Math.ceil(count / 4) * 4;
        while (notes.length < beatsUsed) {
            notes.push(REST);
        }
        while (notes.length < perBar) {
            notes.push(REST);
        }
        return notes;
    };
    return [...run(4), ...run(4), ...run(8), ...run(8), ...run(12), ...run(12), ...run(16), ...run(16)];
}

function stringCrossing(): Beat[] {
    const pair = (low: number, high: number, fret: number, upstroke: boolean): Beat[] => {
        const seq: Beat[] = [];
        for (let i = 0; i < 16; i++) {
            seq.push([n(i % 2 === 0 ? low : high, fret)]);
        }
        // Start on an upstroke: a 16th rest first, so the first note falls on the "e" of the beat
        return upstroke ? [REST, ...seq.slice(0, 15)] : seq;
    };
    return [
        ...pair(5, 4, 5, false),
        ...pair(4, 3, 5, false),
        ...pair(3, 2, 5, false),
        ...pair(2, 1, 5, false),
        ...pair(5, 4, 5, true),
        ...pair(4, 3, 5, true),
        ...pair(3, 2, 5, true),
        ...pair(2, 1, 5, true),
    ];
}

function skippedString(): Beat[] {
    const out: Beat[] = [];
    for (const [a, b] of [[5, 3], [4, 2], [3, 1]]) {
        for (let i = 0; i < 16; i++) {
            out.push([n(i % 2 === 0 ? a : b, 5)]);
        }
    }
    for (const [a, b] of [[3, 5], [2, 4], [1, 3]]) {
        for (let i = 0; i < 16; i++) {
            out.push([n(i % 2 === 0 ? a : b, 5)]);
        }
    }
    return out;
}

function accentShift(): Beat[] {
    const out: Beat[] = [];
    for (let accentAt = 0; accentAt < 4; accentAt++) {
        for (let i = 0; i < 16; i++) {
            out.push([n(3, 5 + (i % 4), i % 4 === accentAt)]);
        }
    }
    return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fretting hand

/** Spider walk: the four fingers walk a diagonal across the strings and back */
function spider(): Beat[] {
    const group = (s: number): Beat[] => [0, 1, 2, 3].map((o) => [n(s - o, 5 + o)]).filter((b) => b[0].s >= 1);
    const up: Beat[] = [];
    for (const s of [6, 5, 4]) {
        up.push(...group(s));
    }
    const down: Beat[] = [];
    for (const s of [4, 5, 6]) {
        down.push(...group(s).reverse());
    }
    return fill([...up, ...down], 16);
}

/** Two-note trills on one string: 1-2, 1-3 and 1-4, a bar of each, hammered and pulled */
function trills(): Beat[] {
    const out: Beat[] = [];
    for (const [a, b] of [[5, 6], [5, 7], [5, 8]]) {
        for (let i = 0; i < 16; i++) {
            out.push([n(3, i % 2 === 0 ? a : b)]);
        }
    }
    for (const [a, b] of [[5, 6], [5, 7], [5, 8]]) {
        for (let i = 0; i < 16; i++) {
            out.push([n(2, i % 2 === 0 ? a : b)]);
        }
    }
    return out;
}

/** Six-note legato run in triplets: three notes on one string, three on the next, climbing and returning */
function legatoTriplets(): Beat[] {
    const up: Beat[] = [];
    const strings: [number, number[]][] = [[6, [5, 7, 8]], [5, [5, 7, 8]], [4, [5, 7, 9]], [3, [4, 5, 7]], [2, [5, 7, 8]], [1, [5, 7, 8]]];
    for (const [s, frets] of strings) {
        up.push(...frets.map((f) => [n(s, f)]));
    }
    const down = [...up].reverse();
    return [...up, ...down];
}

// ---------------------------------------------------------------------------------------------------------------------
// Scales

const midiOf = (s: number, f: number) => OPEN_MIDI[s] + f;

/** G major, three notes to a string from the 6th string: up and back in triplets */
function threeNotesPerString(): Beat[] {
    const shape: [number, number[]][] = [
        [6, [3, 5, 7]],
        [5, [3, 5, 7]],
        [4, [4, 5, 7]],
        [3, [4, 5, 7]],
        [2, [5, 7, 8]],
        [1, [5, 7, 8]],
    ];
    const up: Beat[] = shape.flatMap(([s, frets]) => frets.map((f) => [n(s, f)]));
    return [...up, ...[...up].reverse()];
}

/** The notes of a scale (pitch classes) laid out as a box: on each string the two or three notes nearest a fret */
function boxNotes(scalePcs: number[], centre: number, perString: number): Beat[] {
    const out: Beat[] = [];
    for (const s of [6, 5, 4, 3, 2, 1]) {
        const frets: number[] = [];
        for (let f = 0; f <= 22; f++) {
            if (scalePcs.includes(midiOf(s, f) % 12)) {
                frets.push(f);
            }
        }
        let best = 0;
        let bestDistance = Infinity;
        for (let i = 0; i + perString <= frets.length; i++) {
            const window = frets.slice(i, i + perString);
            const mean = window.reduce((a, b) => a + b, 0) / perString;
            const distance = Math.abs(mean - centre) + (window[perString - 1] - window[0] > 4 ? 10 : 0);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = i;
            }
        }
        out.push(...frets.slice(best, best + perString).map((f) => [n(s, f)]));
    }
    return out;
}

const A_MINOR_PENTATONIC = [9, 0, 2, 4, 7];

function pentatonicBox(centre: number): Beat[] {
    const up = boxNotes(A_MINOR_PENTATONIC, centre, 2);
    return [...up, ...[...up].reverse()];
}

function pentatonicBoxes(): Beat[] {
    // Each box up and down, one after another, A minor pentatonic from the 5th fret to the 17th
    const out: Beat[] = [];
    for (const centre of [6.5, 8.5, 11, 13.5, 16]) {
        const up = boxNotes(A_MINOR_PENTATONIC, centre, 2);
        out.push(...up, ...[...up].reverse());
    }
    return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Chords

/** Shell voicings: the root, the 7th and the 3rd (strings, frets lowest first) */
const SHELLS: Record<string, Note[]> = {
    Cmaj7: [n(5, 3), n(3, 4), n(2, 5)],
    Am7: [n(6, 5), n(4, 5), n(3, 5)],
    Dm7: [n(5, 5), n(3, 5), n(2, 6)],
    G7: [n(6, 3), n(4, 3), n(3, 4)],
    Fmaj7: [n(6, 1), n(4, 2), n(3, 2)],
    Em7: [n(6, 0), n(4, 0), n(3, 0)],
};

/** Open chords, lowest string first */
const OPEN_CHORDS: Record<string, Note[]> = {
    G: [n(6, 3), n(5, 2), n(4, 0), n(3, 0), n(2, 0), n(1, 3)],
    C: [n(5, 3), n(4, 2), n(3, 0), n(2, 1), n(1, 0)],
    D: [n(4, 0), n(3, 2), n(2, 3), n(1, 2)],
    Em: [n(6, 0), n(5, 2), n(4, 2), n(3, 0), n(2, 0), n(1, 0)],
    Am: [n(5, 0), n(4, 2), n(3, 2), n(2, 1), n(1, 0)],
};

/** A progression with the chord changing every bar, played as four strums (quarters) */
function strums(chords: Note[][], barsPerChord = 1): Beat[] {
    return chords.flatMap((c) => Array.from({ length: 4 * barsPerChord }, () => c));
}

// ---------------------------------------------------------------------------------------------------------------------
// Theory

/** C major thirds on a string pair, up an octave and back: lower note then upper note, in eighths */
function diatonicThirds(): Beat[] {
    const major = [0, 2, 4, 5, 7, 9, 11];
    // Degrees from middle C (60) up to the C an octave above, as scale steps
    const degreePitch = (d: number) => 60 + major[d % 7] + 12 * Math.floor(d / 7);
    const strings = [3, 2, 1];
    const place = (midi: number): Note => {
        const options = strings.map((s) => onString(midi, s)).filter((x) => x.f >= 0 && x.f <= 12);
        options.sort((a, b) => a.f - b.f);
        return options[0];
    };
    const up: Beat[] = [];
    for (let d = 0; d <= 7; d++) {
        up.push([place(degreePitch(d))], [place(degreePitch(d + 2))]);
    }
    const down = [...up].reverse();
    return [...up, ...down];
}

/** Triad arpeggios by quality, a bar each: root, 3rd, 5th, octave, and back down, on strings 3-2-1 */
function triadQualities(): Beat[] {
    const qualities: number[][] = [
        [0, 4, 7], // major
        [0, 3, 7], // minor
        [0, 3, 6], // diminished
        [0, 4, 8], // augmented
    ];
    const root = 60; // C
    const out: Beat[] = [];
    for (const q of qualities) {
        const notes = [
            onString(root + q[0], 3),
            onString(root + q[1], 2),
            onString(root + q[2], 1),
            onString(root + 12, 1),
        ];
        out.push(...notes.map((x) => [x]), ...[...notes].reverse().map((x) => [x]));
    }
    return out;
}

/** The natural notes along the 6th and then the 5th string, up and back, one per beat */
function naturalNotes(): Beat[] {
    const natural = [0, 2, 4, 5, 7, 9, 11];
    const run = (s: number): Beat[] => {
        const frets: number[] = [];
        for (let f = 0; f <= 12; f++) {
            if (natural.includes(midiOf(s, f) % 12)) {
                frets.push(f);
            }
        }
        const up = frets.map((f) => [n(s, f)]);
        return [...up, ...[...up].reverse().slice(1), REST];
    };
    return [...run(6), ...run(5)];
}

// ---------------------------------------------------------------------------------------------------------------------

const CORE_DRILLS: DrillDef[] = [
    // Picking
    chromaticDrill(
        "chromatic-1234",
        "Chromatic 1-2-3-4",
        [0, 1, 2, 3],
        "1-2-3-4",
        "picking",
        "One finger per fret, all six strings, up and back. Strict alternate picking, starting on a downstroke. Keep the fingers close to the fretboard.",
    ),
    {
        slug: "single-string-bursts",
        title: "Single-string bursts",
        category: "picking",
        summary: "Short bursts of sixteenths that stop on a downbeat, growing from 4 to 16 notes",
        how: "Alternate pick each burst, then stop dead on the next downbeat. Two bars each of 4, 8, 12 and 16 notes. Notice where tension creeps in, and relax it.",
        startBpm: 60,
        loops: 2,
        tex: file("Single-string bursts", bars(singleStringBursts(), 16, 16)),
    },
    {
        slug: "string-crossing",
        title: "String-crossing loop",
        category: "picking",
        summary: "Two notes alternating on adjacent strings, started on a downstroke and then on an upstroke",
        how: "Strict alternate picking. The first four bars start on a downstroke; the last four begin after a sixteenth rest, so you start on an upstroke.",
        startBpm: 60,
        loops: 2,
        tex: file("String-crossing loop", bars(stringCrossing(), 16, 16)),
    },
    {
        slug: "skipped-string-crossing",
        title: "Skipped-string crossing",
        category: "picking",
        summary: "Alternating between strings with one between them, up and then down the neck",
        how: "Alternate pick, keeping the motion small. The skipped string must not sound: let the pick pass over it.",
        startBpm: 56,
        loops: 2,
        tex: file("Skipped-string crossing", bars(skippedString(), 16, 16)),
    },
    {
        slug: "accent-shifting",
        title: "Accent shifting",
        category: "picking",
        summary: "A loop of sixteenths with the accent moving from the 1st to the 2nd, 3rd and 4th note",
        how: "Alternate pick a steady loop and push the accent harder, a bar at a time, onto the 1st, 2nd, 3rd and 4th note of each group. The pulse must not drag or rush.",
        startBpm: 60,
        loops: 2,
        tex: file("Accent shifting", bars(accentShift(), 16, 16)),
    },

    // Fretting hand
    chromaticDrill(
        "chromatic-1324",
        "Chromatic 1-3-2-4",
        [0, 2, 1, 3],
        "in the order 1-3-2-4",
        "fretting",
        "The same chromatic walk with the fingers in the order 1-3-2-4, all six strings, up and back. Alternate pick; keep the unused fingers hovering.",
    ),
    chromaticDrill(
        "chromatic-1423",
        "Chromatic 1-4-2-3",
        [0, 3, 1, 2],
        "in the order 1-4-2-3",
        "fretting",
        "The chromatic walk in the order 1-4-2-3, all six strings, up and back. The 1-4 stretch first is the hard part: keep the hand relaxed.",
    ),
    chromaticDrill(
        "chromatic-1243",
        "Chromatic 1-2-4-3",
        [0, 1, 3, 2],
        "in the order 1-2-4-3",
        "fretting",
        "The chromatic walk in the order 1-2-4-3, all six strings, up and back. Aim for even volume on every note.",
    ),
    {
        slug: "spider-walk",
        title: "Spider walk",
        category: "fretting",
        summary: "The four fingers walk a diagonal across three strings, then back",
        how: "Fingers 1-2-3-4 on frets 5-8, each finger on its own string, moving the diagonal across the neck. Alternate pick and keep every finger down until it is needed.",
        startBpm: 56,
        loops: 4,
        tex: file("Spider walk", bars(spider(), 16, 16)),
    },
    {
        slug: "trills-12-13-14",
        title: "Hammer-on and pull-off trills",
        category: "fretting",
        summary: "Trills between fingers 1-2, 1-3 and 1-4, on two strings",
        how: "Pick the first note only; hammer on and pull off for the rest. A bar each of 1-2, 1-3 and 1-4 on the 3rd string, then again on the 2nd. Even volume, even timing.",
        startBpm: 60,
        loops: 2,
        tex: file("Hammer-on and pull-off trills", bars(trills(), 16, 16)),
    },
    {
        slug: "legato-triplets",
        title: "Six-note legato run",
        category: "fretting",
        summary: "Three notes a string in triplets, climbing the strings and back",
        how: "Pick the first note of each string, hammer on the next two coming up, and pull off coming down. Triplets: three notes to every beat.",
        startBpm: 50,
        loops: 4,
        tex: file("Six-note legato run", bars(legatoTriplets(), 8, 12, true)),
    },

    // Scales
    {
        slug: "scale-three-notes-per-string",
        title: "Three notes per string: G major",
        category: "scales",
        summary: "A seven-note scale shape with three notes on every string, up and back in triplets",
        how: "Strict alternate picking. With three notes to a string, each new string starts on the opposite pick stroke from the last, which shows up any weak string change.",
        startBpm: 50,
        loops: 4,
        tex: file("Three notes per string: G major", bars(threeNotesPerString(), 8, 12, true)),
    },
    {
        slug: "pentatonic-box-1",
        title: "A minor pentatonic, box 1",
        category: "scales",
        summary: "The first pentatonic box, up and back in sixteenths",
        how: "Alternate pick, two notes to a string, starting on a downstroke. Say the root (A) as you pass it.",
        startBpm: 60,
        loops: 4,
        tex: file("A minor pentatonic, box 1", bars(fill(pentatonicBox(6.5), 16), 16, 16)),
    },
    {
        slug: "pentatonic-five-boxes",
        title: "A minor pentatonic, five boxes",
        category: "scales",
        summary: "All five pentatonic boxes in a row, each up and back, from the 5th fret to the 17th",
        how: "Up and back through each box in sixteenths, then slide into the next box. Keep your eyes on the shapes joining up.",
        startBpm: 50,
        loops: 1,
        tex: file("A minor pentatonic, five boxes", bars(fill(pentatonicBoxes(), 16), 16, 16)),
    },

    // Shell chords and chord changes
    {
        slug: "shell-two-five-one",
        title: "Shell chords: ii-V-I in C",
        category: "chords",
        summary: "Dm7 to G7 to Cmaj7 as three-note shell voicings",
        how: "Root, 7th and 3rd only: Dm7 (root on the 5th string), G7 (root on the 6th), Cmaj7 (root on the 5th). Move as one shape, with the fewest fingers lifting. Four strums to the bar.",
        startBpm: 50,
        loops: 4,
        tex: file("Shell chords: ii-V-I in C", bars(strums([SHELLS.Dm7, SHELLS.G7, SHELLS.Cmaj7, SHELLS.Cmaj7]), 4, 4)),
    },
    {
        slug: "shell-one-six-two-five",
        title: "Shell chords: I-vi-ii-V in C",
        category: "chords",
        summary: "Cmaj7, Am7, Dm7 and G7 as shell voicings, switching strings between roots",
        how: "Shells on the 5th and 6th string roots: Cmaj7 (5th), Am7 (6th), Dm7 (5th), G7 (6th). Look ahead to the next root while you strum.",
        startBpm: 50,
        loops: 4,
        tex: file("Shell chords: I-vi-ii-V in C", bars(strums([SHELLS.Cmaj7, SHELLS.Am7, SHELLS.Dm7, SHELLS.G7]), 4, 4)),
    },
    {
        slug: "open-chord-changes",
        title: "Open chord changes: G, C, D, Em",
        category: "chords",
        summary: "The four classic open chords, a change every bar",
        how: "Four strums to a bar, changing on the downbeat without stopping the strum. Fingers should arrive together, and cleanly.",
        startBpm: 50,
        loops: 4,
        tex: file("Open chord changes: G, C, D, Em", bars(strums([OPEN_CHORDS.G, OPEN_CHORDS.C, OPEN_CHORDS.D, OPEN_CHORDS.Em]), 4, 4)),
    },

    // Theory
    {
        slug: "theory-diatonic-thirds",
        title: "Diatonic thirds: C major",
        category: "theory",
        summary: "Every third in C major, played as two notes, up an octave and back, on the top three strings",
        how: "Play each pair (a note and the note a third above it), naming the intervals as you go: major or minor third, depending on the scale step.",
        startBpm: 50,
        loops: 2,
        tex: file("Diatonic thirds: C major", bars(diatonicThirds(), 8, 8)),
    },
    {
        slug: "theory-triad-qualities",
        title: "Triads by quality",
        category: "theory",
        summary: "C major, minor, diminished and augmented triads as arpeggios on the top three strings",
        how: "One bar each: C, Cm, Cdim, Caug. Notice which note moves between each: the 3rd drops a semitone for minor, the 5th drops for diminished.",
        startBpm: 50,
        loops: 4,
        tex: file("Triads by quality", bars(triadQualities(), 8, 8)),
    },
    {
        slug: "theory-natural-notes",
        title: "Natural notes: 6th and 5th string",
        category: "theory",
        summary: "The natural notes along the 6th string and then the 5th, up and back",
        how: "Say the name of each note as you play it: E F G A B C D E on the 6th string, then A B C D E F G A on the 5th. Notice the half steps between E-F and B-C.",
        startBpm: 50,
        loops: 2,
        tex: file("Natural notes: 6th and 5th string", bars(naturalNotes(), 4, 4)),
    },
];

// ---------------------------------------------------------------------------------------------------------------------
// More drills

/** Pad with rests to a whole number of bars */
function pad(beats: Beat[], perBar: number): Beat[] {
    const out = [...beats];
    while (out.length % perBar !== 0) {
        out.push(REST);
    }
    return out;
}

/** The notes of a three-notes-per-string position of a scale, lowest string first */
const threeNps = (pcs: number[], centre: number): Beat[] => boxNotes(pcs, centre, 3);

const G_MAJOR = [7, 9, 11, 0, 2, 4, 6];
/** A blues scale, box 1 (5th fret): the minor pentatonic box plus the flat five on the 5th string */
function bluesBox(): Beat[] {
    const shape: [number, number[]][] = [[6, [5, 8]], [5, [5, 6, 7]], [4, [5, 7]], [3, [5, 7]], [2, [5, 8]], [1, [5, 8]]];
    const up = shape.flatMap(([s, frets]) => frets.map((f) => [n(s, f)]));
    return [...up, ...[...up].reverse()];
}

/** A scale line cut into overlapping groups ("threes": 1-2-3, 2-3-4, 3-4-5 ...) */
function sequence(line: Beat[], size: number): Beat[] {
    const out: Beat[] = [];
    for (let i = 0; i + size <= line.length; i++) {
        out.push(...line.slice(i, i + size));
    }
    return out;
}

/** Chromatic frets 5-8 with pick strokes written as hammer-ons: pick the first note of each string only */
function legatoChromatic(): string {
    const lines: string[] = [];
    for (const s of [6, 5, 4, 3, 2, 1]) {
        lines.push(`5.${s} 6.${s}{h} 7.${s}{h} 8.${s}{h}`);
    }
    for (const s of [1, 2, 3, 4, 5, 6]) {
        lines.push(`8.${s} 7.${s}{h} 6.${s}{h} 5.${s}{h}`);
    }
    // 48 sixteenths = three bars
    const all = lines.join(" ").split(" ");
    const out: string[] = [];
    for (let i = 0; i < all.length; i += 16) {
        out.push(`:16 ${all.slice(i, i + 16).join(" ")} |`);
    }
    return out.join("\n");
}

/** Slides between two positions on one string, legato slides in eighths, up and back across three strings */
function slides(): string {
    const bar = (s: number) => `:8 5.${s}{sl} 7.${s} 7.${s}{sl} 9.${s} 9.${s}{sl} 7.${s} 7.${s}{sl} 5.${s} |`;
    return [bar(4), bar(3), bar(2), bar(1)].join("\n");
}

/** Whole-step bends, held for a beat each, on the B and then the G string */
function bends(): string {
    const bar = (s: number, f: number) => `:4 ${f}.${s}{b (0 4)} ${f}.${s}{b (0 4)} ${f + 1}.${s}{b (0 4)} ${f + 1}.${s}{b (0 4)} |`;
    return [bar(2, 7), bar(2, 8), bar(3, 7), bar(3, 9)].join("\n");
}

/** A single note at every subdivision, a bar each: quarters, eighths, triplets, sixteenths, sextuplets */
function subdivisionLadder(): string {
    const rep = (note: string, count: number, suffix = "") => Array.from({ length: count }, () => note + suffix).join(" ");
    return [
        `:4 ${rep("0.6", 4)} |`,
        `:8 ${rep("0.6", 8)} |`,
        `:8 ${rep("0.6", 12, " {tu 3}")} |`,
        `:16 ${rep("0.6", 16)} |`,
        `:16 ${rep("0.6", 24, " {tu 6}")} |`,
    ].join("\n");
}

/** The metal gallop: an eighth and two sixteenths, palm muted, over a changing root */
function gallop(): string {
    const bar = (fret: number) => Array.from({ length: 4 }, () => `:8 ${fret}.6{pm} :16 ${fret}.6{pm} ${fret}.6{pm}`).join(" ") + " |";
    return [0, 0, 3, 5].map(bar).join("\n");
}

/** An open string sounding between every fretted note, on the next string up */
function pedalPoint(): Beat[] {
    const out: Beat[] = [];
    for (const [pedal, line] of [[4, 3], [3, 2], [2, 1], [3, 2]]) {
        for (let i = 0; i < 8; i++) {
            out.push([n(pedal, 0)], [n(line, 5 + (i % 4))]);
        }
    }
    return out;
}

/** Chromatic with the fingers stretched: frets 5-6-8-9 */
function stretchChromatic(): Beat[] {
    const frets = [5, 6, 8, 9];
    const up: Beat[] = [];
    for (const s of [6, 5, 4, 3, 2, 1]) {
        up.push(...frets.map((f) => [n(s, f)]));
    }
    const down: Beat[] = [];
    for (const s of [1, 2, 3, 4, 5, 6]) {
        down.push(...[...frets].reverse().map((f) => [n(s, f)]));
    }
    return [...up, ...down];
}

/** The chord, then its notes as an arpeggio: bass, then the top three strings up and down */
function arpeggios(chords: Note[][]): Beat[] {
    return chords.flatMap((c) => {
        const bass = c[0];
        const top = c.slice(-3);
        return [[bass], [top[0]], [top[1]], [top[2]], [top[1]], [top[0]], [top[1]], [top[2]]];
    });
}

/** A strum pattern in eighths: where a chord falls (1) and where it rests (0), a bar per chord */
function strumPattern(chords: Note[][], pattern: number[]): Beat[] {
    return chords.flatMap((c) => pattern.map((hit) => (hit ? c : REST)));
}

const barre = (root: number, shape: "E" | "A"): Note[] =>
    shape === "E"
        ? [n(6, root), n(5, root + 2), n(4, root + 2), n(3, root + 1), n(2, root), n(1, root)]
        : [n(5, root), n(4, root + 2), n(3, root + 2), n(2, root + 2), n(1, root)];

const power = (fret: number, string: 6 | 5 | 4): Note[] => [n(string, fret), n(string - 1, fret + 2)];

/** Octave shapes: the root on the 6th string with its octave on the 4th, up the natural notes and back */
function octaveShapes(): Beat[] {
    const natural = [0, 1, 3, 5, 7, 8, 10, 12];
    const up: Beat[] = natural.map((f) => [n(6, f), n(4, f + 2)]);
    return [...up, ...[...up].reverse().slice(1), REST];
}

/** Root and interval, one after another, from C up to the octave */
function intervalsFromC(): Beat[] {
    const place = (midi: number): Note => {
        const options = [5, 4, 3, 2].map((s) => onString(midi, s)).filter((x) => x.f >= 0 && x.f <= 12);
        options.sort((a, b) => a.f - b.f);
        return options[0];
    };
    const root = place(48);
    return pad(
        [2, 4, 5, 7, 9, 11, 12].flatMap((semi) => [[root], [place(48 + semi)]]),
        4,
    );
}

/** The four seventh-chord arpeggios on C, a bar each */
function seventhArpeggios(): Beat[] {
    const qualities: number[][] = [
        [0, 4, 7, 11], // maj7
        [0, 4, 7, 10], // 7
        [0, 3, 7, 10], // m7
        [0, 3, 6, 10], // m7b5
    ];
    return qualities.flatMap((q) => {
        const notes = [onString(60 + q[0], 3), onString(60 + q[1], 2), onString(60 + q[2], 1), onString(60 + q[3], 1)];
        return [...notes.map((x) => [x]), ...[...notes].reverse().slice(1).map((x) => [x]), REST];
    });
}

/** A major scale on one string, up and back, one note a beat */
function oneStringMajor(): Beat[] {
    const frets = [0, 2, 4, 5, 7, 9, 11, 12];
    const up = frets.map((f) => [n(5, f)]);
    return [...up, ...[...up].reverse().slice(1), REST];
}

/** The 12-bar blues shuffle in A: root and fifth, then root and sixth */
function bluesShuffle(): Beat[] {
    const at = (root: 6 | 5): Beat[] => {
        // A: open A string with D string 2 and 4; D: D string 5 with G string 7 and 9; E: low E with A string 2 and 4
        const dyad = (fifth: boolean): Beat =>
            root === 6 ? [n(6, 0), n(5, fifth ? 2 : 4)] : [n(5, 5), n(4, fifth ? 7 : 9)];
        return Array.from({ length: 8 }, (_, i) => dyad(i % 2 === 0));
    };
    const A: Beat[] = Array.from({ length: 8 }, (_, i) => [n(5, 0), n(4, i % 2 === 0 ? 2 : 4)]);
    const D = at(5);
    const E = at(6);
    return [A, A, A, A, D, D, A, A, E, D, A, E].flat();
}

const SHELLS_DOM = {
    G7: [n(6, 3), n(4, 3), n(3, 4)],
    C7: [n(5, 3), n(3, 3), n(2, 5)],
    D7: [n(5, 5), n(3, 5), n(2, 7)],
};

const MORE_OPEN: Record<string, Note[]> = {
    A: [n(5, 0), n(4, 2), n(3, 2), n(2, 2), n(1, 0)],
    E: [n(6, 0), n(5, 2), n(4, 2), n(3, 1), n(2, 0), n(1, 0)],
    Dm: [n(4, 0), n(3, 2), n(2, 3), n(1, 1)],
};
const O = { ...OPEN_CHORDS, ...MORE_OPEN };

const chordDrill = (slug: string, title: string, summary: string, how: string, beats: Beat[], value: 8 | 4 = 4, perBar = 4, bpm = 50): DrillDef => ({
    slug,
    title,
    category: "chords",
    summary,
    how,
    startBpm: bpm,
    loops: 4,
    tex: file(title, bars(beats, value, perBar)),
});

const rawDrill = (slug: string, title: string, category: DrillCategory, summary: string, how: string, body: string, startBpm = 60, loops = 4): DrillDef => ({
    slug,
    title,
    category,
    summary,
    how,
    startBpm,
    loops,
    tex: file(title, body),
});

const beatDrill = (slug: string, title: string, category: DrillCategory, summary: string, how: string, beats: Beat[], value: 16 | 8 | 4, perBar: number, startBpm = 60, loops = 4, triplets = false): DrillDef => ({
    slug,
    title,
    category,
    summary,
    how,
    startBpm,
    loops,
    tex: file(title, bars(beats, value, perBar, triplets)),
});

const MORE_DRILLS: DrillDef[] = [
    // Picking
    rawDrill(
        "subdivision-ladder",
        "Subdivision ladder",
        "picking",
        "One note, a bar each of quarters, eighths, triplets, sixteenths and sextuplets",
        "Pick a single open string through every subdivision without the tempo wobbling. Feel the pulse on each beat, and change gear on the downbeat.",
        subdivisionLadder(),
        50,
        3,
    ),
    rawDrill(
        "palm-muted-gallop",
        "Palm-muted gallop",
        "picking",
        "The gallop rhythm (an eighth and two sixteenths) on the low strings, palm muted",
        "Down, down-up: a downstroke on the eighth, then a down and an up for the two sixteenths. Rest the heel of the picking hand on the bridge for the mute. Roots E, E, G, A.",
        gallop(),
        60,
        4,
    ),
    beatDrill(
        "pedal-point-picking",
        "Pedal-point picking",
        "picking",
        "An open string sounding between every fretted note, on the next string up",
        "Strict alternate picking. Every other note is the open pedal string, so each fretted note lands on the same pick stroke. That is the point of the drill.",
        pedalPoint(),
        16,
        16,
        56,
        2,
    ),

    // Fretting hand
    chromaticDrill(
        "chromatic-1342",
        "Chromatic 1-3-4-2",
        [0, 2, 3, 1],
        "in the order 1-3-4-2",
        "fretting",
        "The chromatic walk in the order 1-3-4-2, all six strings, up and back.",
    ),
    chromaticDrill(
        "chromatic-1432",
        "Chromatic 1-4-3-2",
        [0, 3, 2, 1],
        "in the order 1-4-3-2",
        "fretting",
        "The chromatic walk in the order 1-4-3-2, all six strings, up and back. The ring finger and little finger are the ones to watch.",
    ),
    beatDrill(
        "stretch-chromatic",
        "Stretch chromatic 1-2-4-5",
        "fretting",
        "The walk with a gap: frets 5, 6, 8, 9 on every string",
        "Index, middle, pinky and a stretched ring, with the stretch coming from the hand, not the wrist. Alternate pick, all six strings, up and back.",
        stretchChromatic(),
        16,
        16,
        50,
        4,
    ),
    rawDrill(
        "legato-chromatic",
        "Legato chromatic",
        "fretting",
        "Pick the first note of each string; hammer on and pull off the rest",
        "One pick stroke per string: hammer 5-6-7-8 on the way up, pull 8-7-6-5 off on the way down. Even volume on every note.",
        legatoChromatic(),
        50,
        4,
    ),
    rawDrill(
        "legato-slides",
        "Legato slides",
        "fretting",
        "Slides between the 5th, 7th and 9th frets on four strings",
        "Pick the note, slide to the next, and keep the volume even through the slide. A bar on each of the 4th, 3rd, 2nd and 1st strings.",
        slides(),
        60,
        4,
    ),
    rawDrill(
        "whole-step-bends",
        "Whole-step bends",
        "fretting",
        "A whole-step bend a beat, on the 2nd and 3rd strings, in tune",
        "Bend up a whole step, in tune, and hold it for the beat. Use the ring finger with the middle and index behind it, and check the pitch against the fretted note two frets higher.",
        bends(),
        50,
        4,
    ),

    // Scales
    beatDrill(
        "scale-sequence-threes",
        "G major in threes",
        "scales",
        "The three-notes-per-string G major, up in overlapping groups of three",
        "1-2-3, 2-3-4, 3-4-5 and so on up the scale, alternate picking, in sixteenths. Look for where the groups cross the strings.",
        sequence(threeNotesPerString().slice(0, 18), 3),
        16,
        16,
        50,
        3,
    ),
    beatDrill(
        "scale-sequence-fours",
        "G major in fours",
        "scales",
        "The three-notes-per-string G major, up in overlapping groups of four",
        "1-2-3-4, 2-3-4-5, 3-4-5-6 and so on up the scale. Four against three: the groups shift across the pick strokes.",
        pad(sequence(threeNotesPerString().slice(0, 18), 4), 16),
        16,
        16,
        50,
        2,
    ),
    beatDrill(
        "pentatonic-sequence-threes",
        "A minor pentatonic in threes",
        "scales",
        "The first pentatonic box, up in overlapping groups of three, then down",
        "A familiar lick shape: 1-2-3, 2-3-4, 3-4-5 up the box, then back down the same way. Alternate pick.",
        pad([...sequence(boxNotes(A_MINOR_PENTATONIC, 6.5, 2), 3), ...sequence([...boxNotes(A_MINOR_PENTATONIC, 6.5, 2)].reverse(), 3)], 16),
        16,
        16,
        56,
        2,
    ),
    beatDrill(
        "blues-scale-box-1",
        "A blues scale, box 1",
        "scales",
        "The minor pentatonic with the flat five added, up and back in sixteenths",
        "The minor pentatonic box with the blue note added on the 5th string: 5-6-7. Lean on the 6th fret, do not stay on it.",
        pad(bluesBox(), 16),
        16,
        16,
        56,
        2,
    ),
    ...[8.5, 11, 13.5, 16].map((centre, i): DrillDef =>
        beatDrill(
            `pentatonic-box-${i + 2}`,
            `A minor pentatonic, box ${i + 2}`,
            "scales",
            `Box ${i + 2} of the A minor pentatonic, up and back in sixteenths`,
            "Alternate pick, two notes to a string. Say the root (A) as you pass it.",
            fill(pentatonicBox(centre), 16),
            16,
            16,
            60,
            4,
        )
    ),

    // Shell chords and chord changes
    chordDrill(
        "shell-blues-g",
        "Shell chords: 12-bar blues in G",
        "Dominant shells G7, C7 and D7 through the twelve bars",
        "Root, flat 7th and 3rd, four strums to a bar. The 12 bars go G7 x4, C7 x2, G7 x2, D7, C7, G7, D7. Aim for the smallest move between shapes.",
        strums([SHELLS_DOM.G7, SHELLS_DOM.G7, SHELLS_DOM.G7, SHELLS_DOM.G7, SHELLS_DOM.C7, SHELLS_DOM.C7, SHELLS_DOM.G7, SHELLS_DOM.G7, SHELLS_DOM.D7, SHELLS_DOM.C7, SHELLS_DOM.G7, SHELLS_DOM.D7]),
        4,
        4,
        50,
    ),
    chordDrill(
        "open-changes-a-d-e",
        "Open chord changes: A, D, E",
        "The three chords of a 12-bar in A, a change every bar",
        "Four strums to a bar, changing on the downbeat without stopping the strum.",
        strums([O.A, O.D, O.E, O.A]),
    ),
    chordDrill(
        "open-changes-am-c-g-d",
        "Open chord changes: Am, C, G, D",
        "A common folk and pop loop, a change every bar",
        "Four strums to a bar. Think ahead to the next shape while the current one rings.",
        strums([O.Am, O.C, O.G, O.D]),
    ),
    chordDrill(
        "open-changes-em-c-g-d",
        "Open chord changes: Em, C, G, D",
        "Another staple loop, a change every bar",
        "Four strums to a bar. Keep the strum going through every change, even if a chord is incomplete.",
        strums([O.Em, O.C, O.G, O.D]),
    ),
    chordDrill(
        "changes-g-c",
        "One-minute changes: G to C",
        "Two chords back and forth, one change every bar",
        "The classic one-minute changes: how clean can the change be at tempo? Strum four to the bar, landing both chords on the downbeat.",
        strums([O.G, O.C, O.G, O.C]),
        4,
        4,
        56,
    ),
    chordDrill(
        "changes-d-a",
        "One-minute changes: D to A",
        "Two chords back and forth, one change every bar",
        "Four strums to the bar. D and A share a finger position: use that to move together.",
        strums([O.D, O.A, O.D, O.A]),
        4,
        4,
        56,
    ),
    chordDrill(
        "changes-am-dm",
        "One-minute changes: Am to Dm",
        "Two minor chords back and forth, one change every bar",
        "Four strums to the bar. Keep the first finger planted on the 1st fret where you can.",
        strums([O.Am, O.Dm, O.Am, O.Dm]),
        4,
        4,
        56,
    ),
    chordDrill(
        "barre-e-shape",
        "Barre chords: E shape, F to B-flat",
        "The E-shape barre moving up the neck: F, G, A, B-flat",
        "Barre across the first finger, the same shape each time. Slide the whole shape; do not rebuild it. Four strums to the bar.",
        strums([barre(1, "E"), barre(3, "E"), barre(5, "E"), barre(6, "E")]),
        4,
        4,
        44,
    ),
    chordDrill(
        "barre-a-shape",
        "Barre chords: A shape, B-minor to E",
        "The A-shape barre moving up the neck: B, C, D, E",
        "Barre on the 2nd, 3rd, 5th and 7th frets. Keep the ring finger flat across strings 4 to 2 and mute the unused low string.",
        strums([barre(2, "A"), barre(3, "A"), barre(5, "A"), barre(7, "A")]),
        4,
        4,
        44,
    ),
    chordDrill(
        "power-chord-shifts",
        "Power chord shifts",
        "E5, A5, D5 and G5 in two-note shapes",
        "Root and fifth, a bar each: E5 and A5 on the lowest strings, then D5 and G5 across. Shift the whole shape as one.",
        strums([power(0, 6), power(5, 6), power(5, 5), power(5, 4)]),
        4,
        4,
        56,
    ),
    chordDrill(
        "arpeggio-picking-c-g-am-em",
        "Arpeggio picking: C, G, Am, Em",
        "A bass note then the three top strings, up and down, a chord a bar",
        "Fingers or pick: bass, then the three high strings up and back. Let every note ring over the next.",
        arpeggios([O.C, O.G, O.Am, O.Em]),
        8,
        8,
        50,
    ),
    chordDrill(
        "strum-pattern-d-du-udu",
        "Strum pattern: D-DU-UDU",
        "The all-purpose strum on G, C, D and Em",
        "Down on beat 1, down-up on 2, up on the 'and' of 3, down-up on 4. Keep the picking hand moving in steady eighths and miss the strings where the rests fall.",
        strumPattern([O.G, O.C, O.D, O.Em], [1, 0, 1, 1, 0, 1, 1, 1]),
        8,
        8,
        50,
    ),
    chordDrill(
        "blues-shuffle-a",
        "12-bar blues shuffle in A",
        "The root-and-fifth then root-and-sixth shuffle through a 12-bar blues in A",
        "Eighth notes on the low strings, the root held and the fifth alternating with the sixth. Keep the picking hand steady and the 6th moving cleanly.",
        bluesShuffle(),
        8,
        8,
        56,
    ),

    // Theory
    beatDrill(
        "theory-octave-shapes",
        "Octave shapes",
        "theory",
        "Root on the 6th string with its octave on the 4th, up the natural notes and back",
        "Play each pair together, muting the string between. Name the root as you play it: E F G A B C D E. The shape is the same all the way up.",
        octaveShapes(),
        4,
        4,
        50,
        2,
    ),
    beatDrill(
        "theory-intervals-from-c",
        "Intervals from C",
        "theory",
        "C then each note above it, up to the octave: a 2nd, 3rd, 4th, 5th, 6th, 7th, 8ve",
        "Play the root, then the interval, and name it out loud (major 2nd, major 3rd, perfect 4th...). Listen to how each one sounds against the root.",
        intervalsFromC(),
        4,
        4,
        50,
        2,
    ),
    beatDrill(
        "theory-seventh-arpeggios",
        "Seventh chord arpeggios",
        "theory",
        "Cmaj7, C7, Cm7 and Cm7b5 as arpeggios, a bar each",
        "Four notes up and back down. Notice which note moves between each chord: the 7th flattens from maj7 to 7, the 3rd flattens from 7 to m7, the 5th from m7 to m7b5.",
        seventhArpeggios(),
        8,
        8,
        50,
        4,
    ),
    beatDrill(
        "theory-major-scale-one-string",
        "Major scale on one string",
        "theory",
        "The A major scale along the 5th string, up and back",
        "One note a beat. Say the note names and the scale steps (whole, whole, half, whole, whole, whole, half) as you play.",
        oneStringMajor(),
        4,
        4,
        50,
        2,
    ),
];

/** A drill is repeated until it runs at least this many bars: a short pattern needs time to settle into the hands */
export const MIN_DRILL_BARS = 8;

/** Repeat a drill's bars (each is a self-contained line) until it is at least MIN_DRILL_BARS long */
export function lengthen(tex: string, minBars = MIN_DRILL_BARS): string {
    const lines = tex.split("\n");
    const first = lines.findIndex((l) => l.startsWith(":"));
    const header = lines.slice(0, first);
    const body = lines.slice(first).filter((l) => l.trim() !== "");
    const reps = Math.ceil(minBars / body.length);
    return [...header, ...Array.from({ length: Math.max(1, reps) }, () => body).flat()].join("\n") + "\n";
}

export const DRILLS: DrillDef[] = [...CORE_DRILLS, ...MORE_DRILLS].map((d) => ({ ...d, tex: lengthen(d.tex) }));
