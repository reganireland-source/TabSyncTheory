import { assert, assertEquals } from "jsr:@std/assert@1";
import { analyzeScore, chordAt, classifyPart, type ScoreLike } from "./analyze.ts";
import { bestChord, chordName, detectChords, isDiatonic, romanNumeral, type Slice } from "./chords.ts";
import { analyzeKeys } from "./key.ts";
import { keyName, spellScale } from "./pitch.ts";
import { chordAlteration, chordRole, DEGREE_COLORS, keyAlteration, keyDegree, rolesAt } from "./roles.ts";

// Pitch classes
const [C, Db, D, Eb, E, F, Gb, G, Ab, A, Bb, B] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

function hist(pcs: number[], weight = 1): number[] {
    const h = new Array(12).fill(0);
    for (const pc of pcs) {
        h[pc] += weight;
    }
    return h;
}

function slice(pcs: number[], bass = -1): Slice {
    return { weights: hist(pcs), bass };
}

const MAJOR_SCALE = (tonic: number) => [0, 2, 4, 5, 7, 9, 11].map((s) => (tonic + s) % 12);

Deno.test("spelling: scales use one letter per degree", () => {
    assertEquals(spellScale(Eb, "major"), ["E♭", "F", "G", "A♭", "B♭", "C", "D"]);
    assertEquals(spellScale(Gb, "major"), ["F♯", "G♯", "A♯", "B", "C♯", "D♯", "E♯"]);
    assertEquals(spellScale(1, "minor"), ["C♯", "D♯", "E", "F♯", "G♯", "A", "B"]);
    assertEquals(keyName(Bb, "major"), "B♭ major");
    assertEquals(keyName(D, "minor"), "D minor");
});

Deno.test("key: finds a plain major and a plain minor key", () => {
    const major = analyzeKeys(Array.from({ length: 12 }, () => hist(MAJOR_SCALE(G))));
    assertEquals([major.overall!.tonic, major.overall!.mode], [G, "major"]);
    assertEquals(major.segments.length, 1);
    assertEquals(major.modulates, false);

    // Natural minor on A, with the tonic and fifth stressed as real music does
    const aMinor = hist([A, A, A, B, C, C, D, E, E, E, F, G]);
    const minor = analyzeKeys(Array.from({ length: 12 }, () => aMinor));
    assertEquals([minor.overall!.tonic, minor.overall!.mode], [A, "minor"]);
});

Deno.test("key: gives the two likeliest keys with chances; a clear key is far ahead, a flat one is not", () => {
    const clear = analyzeKeys(Array.from({ length: 12 }, () => hist([A, A, A, B, C, C, D, E, E, E, F, G]))).overall!;
    assertEquals(clear.likely.length, 2);
    assertEquals([clear.likely[0].tonic, clear.likely[0].mode], [clear.tonic, clear.mode]);
    assert(clear.likely[0].p > 0.85 && clear.likely[0].p + clear.likely[1].p <= 1);

    // Every note equally: nothing says which key it is
    const flat = analyzeKeys(Array.from({ length: 12 }, () => hist([C, Db, D, Eb, E, F, Gb, G, Ab, A, Bb, B]))).overall;
    assert(flat === null || flat.likely[0].p < 0.3);
});

Deno.test("key: silence gives no key", () => {
    const result = analyzeKeys(Array.from({ length: 8 }, () => hist([])));
    assertEquals(result.overall, null);
    assertEquals(result.segments, []);
});

Deno.test("key: a real modulation is found, with the border in the right place", () => {
    // 16 bars of C major, then 16 bars up a whole tone in D major
    const bars = [...Array.from({ length: 16 }, () => hist(MAJOR_SCALE(C))), ...Array.from({ length: 16 }, () => hist(MAJOR_SCALE(D)))];
    const result = analyzeKeys(bars);
    assertEquals(result.modulates, true);
    assertEquals(result.segments.length, 2);
    assertEquals([result.segments[0].tonic, result.segments[0].mode], [C, "major"]);
    assertEquals([result.segments[1].tonic, result.segments[1].mode], [D, "major"]);
    assert(Math.abs(result.segments[1].startBar - 16) <= 1, `border at ${result.segments[1].startBar}`);
});

Deno.test("key: one odd bar does not count as a modulation", () => {
    const bars = Array.from({ length: 24 }, () => hist(MAJOR_SCALE(C)));
    bars[10] = hist(MAJOR_SCALE(Gb)); // a stray bar of unrelated notes
    const result = analyzeKeys(bars);
    assertEquals(result.segments.length, 1);
    assertEquals(result.modulates, false);
});

Deno.test("chords: triads, power chords and sevenths", () => {
    const name = (pcs: number[], bass = -1) => {
        const [r] = detectChords([slice(pcs, bass)]);
        return chordName(r.chord!, false);
    };
    assertEquals(name([C, E, G], C), "C");
    assertEquals(name([A, C, E], A), "Am");
    assertEquals(name([E, B], E), "E5"); // no third: a power chord, not E major
    assertEquals(name([G, B, D, F], G), "G7");
    assertEquals(name([C, E, G, B], C), "Cmaj7");
    assertEquals(name([D, G, A], D), "Dsus4");
    assertEquals(name([C, E, G], E), "C/E"); // bass is the third
});

Deno.test("chords: a lone note keeps the chord it sits in, and a rest is N.C.", () => {
    const result = detectChords([slice([C, E, G], C), slice([E]), slice([C, E, G], C), slice([]), slice([G, B, D], G)]);
    assertEquals(result[1].chord?.root, C);
    assertEquals(result[3].chord, null);
    assertEquals(result[4].chord?.root, G);
});

Deno.test("chords: roman numerals follow the key and show major or minor by case", () => {
    const rn = (pcs: number[], bass: number, tonic: number, mode: "major" | "minor") => {
        const chord = detectChords([slice(pcs, bass)])[0].chord!;
        return romanNumeral(chord, tonic, mode);
    };
    assertEquals(rn([G, B, D], G, C, "major"), "V");
    assertEquals(rn([A, C, E], A, C, "major"), "vi");
    assertEquals(rn([Bb, D, F], Bb, C, "major"), "♭VII");
    assertEquals(rn([G, B, D, F], G, C, "major"), "V7");
    assertEquals(rn([D, F, A], D, A, "minor"), "iv");
    const bflat = detectChords([slice([Bb, D, F], Bb)])[0].chord!;
    assertEquals(isDiatonic(bflat, C, "major"), false);
    assertEquals(isDiatonic(bflat, F, "major"), true);
});

/** A score where every bar is one chord played as four quarter-note strums. */
function scoreOf(bars: number[][]): ScoreLike {
    return {
        masterBars: bars.map((_, i) => ({ start: i * 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4, calculateDuration: () => 3840 })),
        tracks: [
            {
                name: "Guitar",
                staves: [{
                    isPercussion: false,
                    bars: bars.map((midi) => ({
                        voices: [{
                            beats: [0, 1, 2, 3].map((q) => ({ playbackStart: q * 960, playbackDuration: 960, notes: midi.map((realValue) => ({ realValue })) })),
                        }],
                    })),
                }],
            },
            {
                name: "Drums",
                staves: [{ isPercussion: true, bars: bars.map(() => ({ voices: [{ beats: [{ playbackStart: 0, playbackDuration: 960, notes: [{ realValue: 36 }] }] }] })) }],
            },
        ],
    };
}

Deno.test("analyze: a I-IV-V-I song gives the key, the chords and their numerals, and skips drums", () => {
    const c = [48, 52, 55];
    const f = [53, 57, 60];
    const g = [55, 59, 62];
    const score = scoreOf([c, f, g, c, c, f, g, c]);
    const analysis = analyzeScore(score);

    assertEquals(analysis.tracksUsed, ["Guitar"]);
    assertEquals(keyName(analysis.key.overall!.tonic, analysis.key.overall!.mode), "C major");
    assertEquals(analysis.chords.map((r) => r.name), ["C", "F", "G", "C", "F", "G", "C"]); // the two C bars in a row are one chord
    assertEquals(analysis.chords.map((r) => r.roman), ["I", "IV", "V", "I", "IV", "V", "I"]);
    assertEquals(analysis.chords.every((r) => r.diatonic), true);

    // The cursor lookup: bar 3 (0-based 2) is G, ticks into the bar don't matter within it
    assertEquals(chordAt(analysis, 2, 1500)?.name, "G");
    assertEquals(chordAt(analysis, 0, 0)?.name, "C");
});

Deno.test("analyze: a song that changes key reports both sections and spells chords for each", () => {
    // Four passes of C-F-G-C, then four of E♭-A♭-B♭-E♭ (a minor third up, flat side)
    const inC = [[48, 52, 55], [53, 57, 60], [55, 59, 62], [48, 52, 55]];
    const inEb = [[51, 55, 58], [56, 60, 63], [58, 62, 65], [51, 55, 58]];
    const bars = [...Array(4).fill(inC).flat(), ...Array(4).fill(inEb).flat()];
    const analysis = analyzeScore(scoreOf(bars));

    assertEquals(analysis.key.modulates, true);
    assertEquals(analysis.key.segments.length, 2);
    assertEquals(keyName(analysis.key.segments[1].tonic, analysis.key.segments[1].mode), "E♭ major");
    const late = analysis.chords.filter((r) => r.startBar >= 16);
    assertEquals(late.map((r) => r.name).slice(0, 4), ["E♭", "A♭", "B♭", "E♭"]); // flats, not D♯ and A♯
    assertEquals(late.map((r) => r.roman).slice(0, 4), ["I", "IV", "V", "I"]);
});

/** A part that plays `notesPerBar[i]` as eighth notes in bar i (rests when empty). */
function partOf(name: string, notesPerBar: number[][], chordal = false, chordTicks = 3840) {
    return {
        name,
        staves: [{
            isPercussion: false,
            bars: notesPerBar.map((notes) => ({
                voices: [{
                    beats: notes.length === 0 ? [] : chordal
                        ? [{ playbackStart: 0, playbackDuration: chordTicks, notes: notes.map((realValue) => ({ realValue })) }]
                        : notes.map((realValue, i) => ({ playbackStart: i * 480, playbackDuration: 480, notes: [{ realValue }] })),
                }],
            })),
        }],
    };
}

Deno.test("parts: chords and low notes are backing, single-note lines are melody", () => {
    const bars = 4;
    const line = partOf("Lead Gtr.", Array(bars).fill([72, 74, 76, 77, 79, 81, 83, 84]));
    const chords = partOf("Guitar 2", Array(bars).fill([48, 52, 55]), true);
    const bass = partOf("Bass", Array(bars).fill([36, 36, 43, 36]));
    const leadWithChords = partOf("Lead Gtr.", Array(bars).fill([60, 64, 67]), true); // named lead, but plays chords
    assertEquals(classifyPart(line), "melody");
    assertEquals(classifyPart(chords), "backing");
    assertEquals(classifyPart(bass), "backing");
    assertEquals(classifyPart(leadWithChords), "backing");
});

Deno.test("cross-check: backing parts settle a key a solo makes unclear", () => {
    // 16 bars. The backing parts plainly sit in C major (one chord stab a bar). The busy "solo" plays a
    // run that, taken alone, points at F# major, so the whole mix is torn between the two.
    const bars = 16;
    const backing = partOf("Piano", Array(bars).fill([48, 52, 55, 60, 64, 67]), true, 960);
    const fSharpRun = [66, 68, 70, 71, 73, 75, 77, 78];
    const solo = partOf("Lead Gtr.", Array(bars).fill(fSharpRun));
    const score: ScoreLike = {
        masterBars: Array.from({ length: bars }, (_, i) => ({ start: i * 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4, calculateDuration: () => 3840 })),
        tracks: [backing, solo],
    };

    const without = analyzeScore(score, { crossCheckKey: false });
    const withCheck = analyzeScore(score, { crossCheckKey: true });

    assertEquals(withCheck.crossCheckPossible, true);
    assertEquals(without.crossCheckPossible, false);
    assertEquals(withCheck.key.overall!.crossChecked, true);
    assertEquals(without.key.overall!.crossChecked, false);
    // With the cross-check the answer is C major; without it the solo drags the answer elsewhere
    assertEquals(keyName(withCheck.key.overall!.tonic, withCheck.key.overall!.mode), "C major");
    assert(keyName(without.key.overall!.tonic, without.key.overall!.mode) !== "C major");
    // The two sources disagree, so it must not claim to be sure
    assert(withCheck.key.overall!.confidence < 0.5);
});

Deno.test("cross-check: a clear key is left alone", () => {
    const inC = partOf("Piano", Array(8).fill([48, 52, 55]), true);
    const lead = partOf("Lead Gtr.", Array(8).fill([60, 62, 64, 65, 67, 69, 71, 72]));
    const score: ScoreLike = {
        masterBars: Array.from({ length: 8 }, (_, i) => ({ start: i * 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4, calculateDuration: () => 3840 })),
        tracks: [inC, lead],
    };
    const result = analyzeScore(score);
    assertEquals(result.key.overall!.crossChecked, false);
    assertEquals(keyName(result.key.overall!.tonic, result.key.overall!.mode), "C major");
});

Deno.test("roles: key degrees follow the scale, and anything else is outside", () => {
    // D major: D E F# G A B C#
    assertEquals([D, E, Gb, G, A, B, Db].map((pc) => keyDegree(pc, D, "major")), [1, 2, 3, 4, 5, 6, 7]);
    assertEquals(keyDegree(C, D, "major"), null); // C natural is outside D major
    assertEquals(keyDegree(Bb, D, "major"), null);
    // A minor (natural): A B C D E F G
    assertEquals([A, B, C, D, E, F, G].map((pc) => keyDegree(pc, A, "minor")), [1, 2, 3, 4, 5, 6, 7]);
    assertEquals(keyDegree(Gb, A, "minor"), null); // G# is the raised 7th, not in natural minor
});

Deno.test("roles: chord roles are intervals above the chord's root", () => {
    const chord = (pcs: number[], bass: number) => detectChords([slice(pcs, bass)])[0].chord!;
    const cMaj = chord([C, E, G], C);
    assertEquals([C, E, G].map((pc) => chordRole(pc, cMaj)), [1, 3, 5]);
    assertEquals(chordRole(B, cMaj), null); // a passing B is not in a C chord
    const cMaj7 = chord([C, E, G, B], C);
    assertEquals(chordRole(B, cMaj7), 7);
    assertEquals(chordRole(Bb, chord([C, E, G, Bb], C)), 7); // C7: the flat seventh is still the 7th
    assertEquals(chordRole(G, chord([D, G, A], D)), 4); // Dsus4: G is the 4th
    assertEquals(chordRole(E, chord([C, D, E, G], C)), 3);
    assertEquals(chordRole(D, chord([C, D, E, G], C)), 2); // Cadd9: the 9th reads as a 2
    assertEquals(chordRole(A, chord([C, Eb, Gb, A], C)), 7); // Cdim7: the sixth above is its seventh
});

Deno.test("roles: on the tonic chord the two views agree; elsewhere they differ", () => {
    // I-IV-V-I in C, four bars each, so the key and chords are settled
    const c = [48, 52, 55];
    const f = [53, 57, 60];
    const g = [55, 59, 62];
    const analysis = analyzeScore(scoreOf([c, f, g, c, c, f, g, c]));

    // Bar 1 is C: E is the 3rd of the chord and the 3rd of the key
    assertEquals(rolesAt(analysis, 0, 0, E), { key: 3, chord: 3, hasChord: true, keyAlteration: 0, chordAlteration: 0 });
    // Bar 2 is F: A is the 3rd of F but the 6th of C major
    assertEquals(rolesAt(analysis, 1, 0, A), { key: 6, chord: 3, hasChord: true, keyAlteration: 0, chordAlteration: 0 });
    // Bar 3 is G: F is outside the G chord (not a chord tone) but the 4th of the key
    assertEquals(rolesAt(analysis, 2, 0, F), { key: 4, chord: null, hasChord: true, keyAlteration: 0, chordAlteration: 0 });
    // A note outside the key entirely
    assertEquals(rolesAt(analysis, 0, 0, Gb).key, null);
});

Deno.test("roles: the palette has one colour per degree", () => {
    assertEquals(DEGREE_COLORS.length, 7);
    assertEquals(new Set(DEGREE_COLORS).size, 7);
});

Deno.test("roles: altered chord tones are flagged against the major scale", () => {
    const chord = (pcs: number[], bass: number) => detectChords([slice(pcs, bass)])[0].chord!;
    const alt = (pc: number, c: ReturnType<typeof chord>) => chordAlteration(pc, c);
    // Major triad: nothing altered. Minor triad: the third is flat.
    const cMaj = chord([C, E, G], C);
    assertEquals([C, E, G].map((pc) => alt(pc, cMaj)), [0, 0, 0]);
    const aMin = chord([A, C, E], A);
    assertEquals([A, C, E].map((pc) => alt(pc, aMin)), [0, 1, 0]); // C is the flat 3rd of A minor
    // Dominant seventh has a flat 7th; major seventh does not
    assertEquals(alt(Bb, chord([C, E, G, Bb], C)), 1);
    assertEquals(alt(B, chord([C, E, G, B], C)), 0);
    // Diminished: flat 3rd and flat 5th; augmented: sharp 5th
    const cDim = chord([C, Eb, Gb], C);
    assertEquals([C, Eb, Gb].map((pc) => alt(pc, cDim)), [0, 1, 1]);
    assertEquals(alt(Ab, chord([C, E, Ab], C)), 2);
    // Diminished seventh: its seventh is double flat
    assertEquals(alt(A, chord([C, Eb, Gb, A], C)), 3);
    // Not a chord tone -> no alteration
    assertEquals(alt(D, cMaj), 0);
});

Deno.test("roles: in a minor key the 3rd, 6th and 7th read flat", () => {
    assertEquals([A, B, C, D, E, F, G].map((pc) => keyAlteration(pc, A, "minor")), [0, 0, 1, 0, 0, 1, 1]);
    assertEquals([C, D, E, F, G, A, B].map((pc) => keyAlteration(pc, C, "major")), [0, 0, 0, 0, 0, 0, 0]);
    assertEquals(keyAlteration(Gb, A, "minor"), 0); // outside the key: nothing to flag
});

/** One part; each bar is four quarter-note beats, each beat a list of notes struck together. */
function scoreFromBeats(bars: number[][][]): ScoreLike {
    return {
        masterBars: bars.map((_, i) => ({ start: i * 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4, calculateDuration: () => 3840 })),
        tracks: [{
            name: "Guitar",
            staves: [{
                isPercussion: false,
                bars: bars.map((beats) => ({
                    voices: [{ beats: beats.map((notes, q) => ({ playbackStart: q * 960, playbackDuration: 960, notes: notes.map((realValue) => ({ realValue })) })) }],
                })),
            }],
        }],
    };
}

Deno.test("chord chart: a lick over one chord stays one chord", () => {
    // Eight eighth notes a bar running up and down E major, passing through F# and A
    const lick = [52, 54, 56, 59, 57, 56, 54, 52];
    const score: ScoreLike = {
        masterBars: Array.from({ length: 4 }, (_, i) => ({ start: i * 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4, calculateDuration: () => 3840 })),
        tracks: [partOf("Guitar", Array(4).fill(lick))],
    };
    const analysis = analyzeScore(score);
    assertEquals(analysis.chords.length, 1);
    assertEquals(analysis.chords[0].name[0], "E");
});

Deno.test("chord chart: two clear chords in a bar get two, one per half", () => {
    const e = [52, 56, 59];
    const a = [57, 61, 64];
    const bar = [e, e, a, a];
    const analysis = analyzeScore(scoreFromBeats([bar, bar, bar, bar]));
    assertEquals(analysis.chords.map((r) => r.name), ["E", "A", "E", "A", "E", "A", "E", "A"]);
});

Deno.test("chord chart: a quick flourish in a bar does not add a chord", () => {
    const e = [52, 56, 59];
    // Three beats of E, then a run through F#, G#, A, B on the last beat
    const flourish = [66, 68, 69, 71];
    const bar = [e, e, e, flourish];
    const analysis = analyzeScore(scoreFromBeats([bar, bar, bar, bar]));
    assertEquals(analysis.chords.length, 1);
    assertEquals(analysis.chords[0].name, "E");
});

Deno.test("chord chart: a chord is not named after a note nobody plays", () => {
    // C#, E, F# fit A6 exactly, but there is no A in it
    const guess = bestChord(slice([Db, E, Gb]));
    assert(guess !== null);
    assert(!(guess.chord.root === A && guess.chord.suffix === "6"), `got ${chordName(guess.chord, false)}`);
});

function barsOf(n: number) {
    return Array.from({ length: n }, (_, i) => ({ start: i * 3840, timeSignatureNumerator: 4, timeSignatureDenominator: 4, calculateDuration: () => 3840 }));
}

Deno.test("chord chart: the bass and keys decide the chord, not the guitar lick over them", () => {
    // The lead lick runs up E major; the bass plays A and the piano holds an A chord. The chord is A.
    const lick = [52, 54, 56, 59, 57, 56, 54, 52];
    const lead = partOf("Lead Gtr.", Array(4).fill(lick));
    const bass = partOf("Bass", Array(4).fill([45, 45, 45, 45]));
    const piano = partOf("Piano", Array(4).fill([57, 61, 64]), true);

    const withBacking = analyzeScore({ masterBars: barsOf(4), tracks: [lead, bass, piano] });
    assertEquals(withBacking.chords.map((r) => r.name), ["A"]);

    // The same lick on its own has nothing else to go on, so it can only say E
    const alone = analyzeScore({ masterBars: barsOf(4), tracks: [lead] });
    assertEquals(alone.chords[0].name[0], "E");
});

Deno.test("chord chart: backing that agrees with the lead raises confidence; a lead alone over backing lowers it", () => {
    const strum = [52, 56, 59];
    const lead = partOf("Lead Gtr.", Array(4).fill([52, 56, 59, 56, 52, 56, 59, 56]));
    const piano = partOf("Piano", Array(4).fill(strum), true);

    const agree = analyzeScore({ masterBars: barsOf(4), tracks: [lead, piano] }).chords[0];
    assertEquals(agree.name, "E");

    // Bars 5-8: only the lead plays; the song still has a piano elsewhere, so this is a lead-only stretch
    const gapPiano = partOf("Piano", [strum, strum, strum, strum, [], [], [], []], true);
    const long = analyzeScore({ masterBars: barsOf(8), tracks: [partOf("Lead Gtr.", Array(8).fill([52, 56, 59, 56, 52, 56, 59, 56])), gapPiano] });
    const early = long.chords.find((r) => r.startBar === 0)!;
    const late = long.chords.find((r) => r.endBar === 7)!;
    assert(early.confidence >= late.confidence, `backed ${early.confidence} vs lead-only ${late.confidence}`);
});

Deno.test("chord chart: a bass part's notes decide the root where the guitar alone could not", () => {
    // C, E, G# is an augmented triad, and every one of its notes could be the root: only the bass can say
    const chord = partOf("Guitar", Array(4).fill([60, 64, 68]), true);
    const overC = analyzeScore({ masterBars: barsOf(4), tracks: [chord, partOf("Bass", Array(4).fill([36, 36, 36, 36]))] });
    const overE = analyzeScore({ masterBars: barsOf(4), tracks: [chord, partOf("Bass", Array(4).fill([40, 40, 40, 40]))] });
    assertEquals(overC.chords[0].name, "Caug");
    assertEquals(overE.chords[0].name, "Eaug");
});
