import { assertEquals } from "jsr:@std/assert@^1.0.17";
import type { KeyAnalysis, KeySegment } from "./key.ts";
import { coverage, recentreKey } from "./recentre.ts";

function segment(startBar: number, endBar: number, tonic: number, mode: "major" | "minor"): KeySegment {
    return { startBar, endBar, tonic, mode, confidence: 0.9, runnerUp: { tonic: 0, mode: "major" }, likely: [], relativeOfPrevious: false, crossChecked: false };
}

const keyOf = (...segments: KeySegment[]): KeyAnalysis => ({ overall: segments[0], segments, modulates: false });

// One bar per entry; a bar's slices all carry the given chord root
function song(bars: { hist: number[]; root: number }[]) {
    const SLICES = 4;
    return {
        barHists: bars.map((b) => b.hist),
        sliceRoots: bars.flatMap((b) => new Array(SLICES).fill(b.root)),
        barFirstSlice: bars.map((_, i) => i * SLICES),
        barSliceCount: bars.map(() => SLICES),
    };
}

// The shape of Estranged's intro: F♯ A B C♯ E with a little D♯, all the notes of B major plus an A
//                  C  C♯ D  D♯ E  F  F♯ G  G♯ A  A♯ B
const DORIAN = [0, 67, 5, 31, 54, 1, 219, 0, 7, 56, 3, 220];

Deno.test("coverage: the share of the notes inside the scale", () => {
    assertEquals(coverage(DORIAN, 11, "major") < coverage(DORIAN, 6, "minor"), true);
    assertEquals(coverage([1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0], 0, "major"), 1);
    assertEquals(coverage(new Array(12).fill(0), 0, "major"), 0);
});

Deno.test("recentreKey: a vamp that starts on F♯ and visits B is F♯ minor, not B major", () => {
    // F♯ 1 bar, F♯ 1 bar, B 2 bars, repeated: the B is held longer, so the chords alone are nearly a tie
    const pattern = [6, 6, 11, 11];
    const bars = Array.from({ length: 16 }, (_, i) => ({ hist: DORIAN.map((w) => w / 16), root: pattern[i % 4] }));
    const { barHists, sliceRoots, barFirstSlice, barSliceCount } = song(bars);
    const result = recentreKey(keyOf(segment(0, 15, 11, "major")), barHists, sliceRoots, barFirstSlice, barSliceCount);
    assertEquals([result.segments[0].tonic, result.segments[0].mode], [6, "minor"]);
    assertEquals(result.segments[0].runnerUp, { tonic: 11, mode: "major" }); // the other way to hear it is kept
    assertEquals(result.segments[0].confidence <= 0.6, true);
    const [first, second] = result.segments[0].likely; // both readings are offered, with chances that add up
    assertEquals([first.tonic, second.tonic], [6, 11]);
    assertEquals(Math.abs(first.p + second.p - 1) < 1e-9, true);
});

Deno.test("recentreKey: a key the notes and chords agree on is left alone", () => {
    // B major with the chords on B and E
    //            C  C♯ D  D♯ E  F  F♯ G  G♯ A  A♯ B
    const hist = [0, 30, 0, 40, 30, 0, 50, 0, 30, 0, 20, 90];
    const bars = Array.from({ length: 8 }, (_, i) => ({ hist: hist.map((w) => w / 8), root: i % 2 ? 4 : 11 }));
    const { barHists, sliceRoots, barFirstSlice, barSliceCount } = song(bars);
    const key = keyOf(segment(0, 7, 11, "major"));
    assertEquals(recentreKey(key, barHists, sliceRoots, barFirstSlice, barSliceCount), key);
});

Deno.test("recentreKey: a section that does not open on F♯ is not called F♯ minor on a tie", () => {
    // Same notes, but now B is the chord that comes first and F♯ is no more common than B (B minor fits the notes better)
    const pattern = [11, 6, 11, 6];
    const bars = Array.from({ length: 16 }, (_, i) => ({ hist: DORIAN.map((w) => w / 16), root: pattern[i % 4] }));
    const { barHists, sliceRoots, barFirstSlice, barSliceCount } = song(bars);
    const result = recentreKey(keyOf(segment(0, 15, 11, "major")), barHists, sliceRoots, barFirstSlice, barSliceCount);
    assertEquals(result.segments[0].tonic, 11);
});

Deno.test("recentreKey: neighbouring sections that end up in the same key become one", () => {
    const bars = Array.from({ length: 16 }, () => ({ hist: DORIAN.map((w) => w / 16), root: 6 }));
    const { barHists, sliceRoots, barFirstSlice, barSliceCount } = song(bars);
    const key = keyOf(segment(0, 7, 11, "major"), segment(8, 15, 6, "minor"));
    const result = recentreKey(key, barHists, sliceRoots, barFirstSlice, barSliceCount);
    assertEquals(result.segments.map((s) => [s.startBar, s.endBar, s.tonic, s.mode]), [[0, 15, 6, "minor"]]);
});

Deno.test("recentreKey: an unsure call for the relative major of the song's home key is the home key", () => {
    // C♯ minor chords throughout (C♯m, A, E, B7-ish roots 1, 9, 4), notes of E major / C♯ minor; the second half was called E major
    const E_MAJOR = [0, 6, 0, 3, 5, 0, 5, 0, 5, 3, 0, 4].map((w) => w / 36); // C♯ D♯ E F♯ G♯ A B
    const bars = Array.from({ length: 16 }, (_, i) => ({ hist: E_MAJOR, root: [1, 1, 4, 1][i % 4] }));
    const { barHists, sliceRoots, barFirstSlice, barSliceCount } = song(bars);
    const first = { ...segment(0, 7, 1, "minor"), likely: [{ tonic: 1, mode: "minor" as const, p: 0.78 }, { tonic: 8, mode: "minor" as const, p: 0.14 }] };
    const second = { ...segment(8, 15, 4, "major"), confidence: 0.2, likely: [{ tonic: 4, mode: "major" as const, p: 0.48 }, { tonic: 1, mode: "minor" as const, p: 0.31 }] };
    const result = recentreKey(keyOf(first, second), barHists, sliceRoots, barFirstSlice, barSliceCount);
    assertEquals(result.segments.length, 1);
    assertEquals([result.segments[0].tonic, result.segments[0].mode], [1, "minor"]);
});

Deno.test("recentreKey: a section the notes call a neighbouring key is the home key when its chords are only the home key's", () => {
    // A minor chords throughout (Am, F, C, G, Dm); the middle was called G major, which has no F or Dm
    const A_MINOR = [4, 0, 3, 0, 4, 3, 0, 4, 0, 5, 0, 1].map((w) => w / 28);
    const G_MAJOR_ISH = [4, 0, 3, 0, 4, 0, 1, 4, 0, 5, 0, 1].map((w) => w / 24);
    const roots = [9, 5, 0, 7, 2, 9, 0, 7];
    const bars = Array.from({ length: 24 }, (_, i) => ({ hist: i >= 8 && i < 16 ? G_MAJOR_ISH : A_MINOR, root: roots[i % 8] }));
    const { barHists, sliceRoots, barFirstSlice, barSliceCount } = song(bars);
    const chordOf = (root: number) => ({ root, suffix: [2, 4, 9].includes(root) ? "m" : "", slashBass: -1 });
    const sliceChords = sliceRoots.map(chordOf);
    const first = { ...segment(0, 7, 9, "minor"), likely: [{ tonic: 9, mode: "minor" as const, p: 0.7 }] };
    const middle = { ...segment(8, 15, 7, "major"), likely: [{ tonic: 7, mode: "major" as const, p: 0.85 }, { tonic: 4, mode: "minor" as const, p: 0.07 }] };
    const last = { ...segment(16, 23, 9, "minor"), likely: [{ tonic: 9, mode: "minor" as const, p: 0.5 }] };
    const result = recentreKey(keyOf(first, middle, last), barHists, sliceRoots, barFirstSlice, barSliceCount, sliceChords);
    assertEquals(result.segments.length, 1);
    assertEquals([result.segments[0].tonic, result.segments[0].mode], [9, "minor"]);
});

Deno.test("recentreKey: a vamp on the home key's V with the home key's own notes is the home key (Purple Rain)", () => {
    // Bb major, then a long stretch resting on F with Eb in it, then Bb again. The profile reads the middle as F major (it
    // dwells on F) but the notes are Bb major: Eb is a main note there, and E is absent.
    //              C   C♯  D   D♯  E   F    F♯  G   G♯  A   A♯   B
    const home = [89, 0, 39, 76, 1, 160, 0, 100, 3, 24, 173, 0];
    const vamp = [387, 1, 90, 159, 3, 667, 0, 199, 12, 185, 348, 0];
    const plan = [
        ...Array.from({ length: 8 }, () => ({ hist: home, root: 10 })),
        ...Array.from({ length: 12 }, (_, i) => ({ hist: vamp, root: i % 4 === 3 ? 10 : 5 })),
        ...Array.from({ length: 8 }, () => ({ hist: home, root: 10 })),
    ];
    const { barHists, sliceRoots, barFirstSlice, barSliceCount } = song(plan);
    const chordOf = (root: number) => ({ root, suffix: "", slashBass: -1 });
    const chords = sliceRoots.map((r) => chordOf(r));
    const sure = (tonic: number) => ({ ...segment(0, 0, tonic, "major"), likely: [{ tonic, mode: "major" as const, p: 0.95 }, { tonic: 0, mode: "major" as const, p: 0.05 }] });
    const key = keyOf({ ...sure(10), startBar: 0, endBar: 7 }, { ...sure(5), startBar: 8, endBar: 19 }, { ...sure(10), startBar: 20, endBar: 27 });
    const result = recentreKey(key, barHists, sliceRoots, barFirstSlice, barSliceCount, chords);
    assertEquals(result.segments.map((s) => [s.tonic, s.mode]), [[10, "major"]]);
});
