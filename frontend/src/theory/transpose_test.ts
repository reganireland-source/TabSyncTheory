import { assertEquals } from "jsr:@std/assert@^1.0.17";
import type { Analysis } from "./analyze.ts";
import { keyName } from "./pitch.ts";
import { shiftAnalysis, tuningShift } from "./transpose.ts";

const STANDARD = [40, 45, 50, 55, 59, 64];
const down = (n: number) => STANDARD.map((p) => p - n);

Deno.test("tuningShift: how far the guitar is tuned down", () => {
    assertEquals(tuningShift(STANDARD), 0);
    assertEquals(tuningShift(down(1)), 1); // E♭ / D♯ standard
    assertEquals(tuningShift(down(2)), 2); // D standard
    assertEquals(tuningShift(down(1).map((p, i) => (i === 0 ? p - 2 : p))), 1); // drop C♯ on an E♭ guitar
});

Deno.test("tuningShift: a drop or open tuning is not a shift; a capo is the other way", () => {
    assertEquals(tuningShift([38, 45, 50, 55, 59, 64]), 0); // drop D
    assertEquals(tuningShift([38, 45, 50, 55, 57, 62]), 0); // DADGAD
    assertEquals(tuningShift(STANDARD, 2), -2); // capo 2: shapes sound two semitones up
    assertEquals(tuningShift(down(1), 1), 0);
    assertEquals(tuningShift(null), 0);
    assertEquals(tuningShift([40, 45, 50, 55]), 0); // a bass an octave up: same names
    assertEquals(tuningShift([28, 33, 38, 43].map((p) => p - 2)), 2); // a bass tuned down a tone
});

Deno.test("shiftAnalysis: F♯ minor heard is G minor played", () => {
    const seg = { startBar: 0, endBar: 9, tonic: 6, mode: "minor" as const, confidence: 1, runnerUp: { tonic: 9, mode: "major" as const }, likely: [], relativeOfPrevious: false, crossChecked: false };
    const analysis = {
        bars: [],
        key: { overall: seg, segments: [seg], modulates: false },
        chords: [
            { startTick: 0, endTick: 1, startBar: 0, endBar: 0, chord: { root: 6, suffix: "m", slashBass: -1 }, name: "F♯m", roman: "i", diatonic: true, confidence: 1, keySegment: 0 },
            { startTick: 1, endTick: 2, startBar: 1, endBar: 1, chord: { root: 9, suffix: "", slashBass: 1 }, name: "A/C♯", roman: "III", diatonic: true, confidence: 1, keySegment: 0 },
            { startTick: 2, endTick: 3, startBar: 2, endBar: 2, chord: null, name: "N.C.", roman: null, diatonic: true, confidence: 1, keySegment: 0 },
        ],
        declaredKey: { tonic: 6, mode: "minor" as const },
        tracksUsed: [],
        partRoles: [],
        crossCheckPossible: false,
    } as unknown as Analysis;

    assertEquals(shiftAnalysis(analysis, 0), analysis);
    const shapes = shiftAnalysis(analysis, 1);
    assertEquals(keyName(shapes.key.overall!.tonic, shapes.key.overall!.mode), "G minor");
    assertEquals(shapes.key.overall, shapes.key.segments[0]); // still the same section, not a copy that has drifted
    assertEquals(shapes.chords.map((c) => c.name), ["Gm", "B♭/D", "N.C."]);
    assertEquals(shapes.chords[0].roman, "i"); // numerals are the same in either view
    assertEquals(analysis.chords[0].name, "F♯m"); // the original is untouched
});
