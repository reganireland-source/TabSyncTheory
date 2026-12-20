import { assert, assertEquals } from "jsr:@std/assert@1";
import { chordTemplates } from "./chords.ts";
import { mod12 } from "./pitch.ts";
import { byPosition, shellPosition, shellTones, shellVoicings, standardShape, STANDARD_TUNING } from "./shapes.ts";

const chord = (root: number, suffix = "") => ({ root, suffix, slashBass: -1 });
const [C, , D, , E, F, , G, , A, Bb, B] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const frets = (c: ReturnType<typeof chord>) => standardShape(c)!.frets.map((f) => (f === null ? "x" : f)).join("");
const shell = (c: ReturnType<typeof chord>, low = 2) => shellVoicings(c, STANDARD_TUNING, low).map((v) => v.voices.map((x) => x.fret));

Deno.test("shapes: the familiar open and barre chords come out as the familiar shapes", () => {
    assertEquals(frets(chord(C)), "x32010");
    assertEquals(frets(chord(G)), "320003");
    assertEquals(frets(chord(D)), "xx0232");
    assertEquals(frets(chord(A)), "x02220");
    assertEquals(frets(chord(E)), "022100");
    assertEquals(frets(chord(A, "m")), "x02210");
    assertEquals(frets(chord(E, "m")), "022000");
    assertEquals(frets(chord(D, "m")), "xx0231");
    assertEquals(frets(chord(G, "7")), "320001");
    assertEquals(frets(chord(C, "maj7")), "x32000");
    assertEquals(frets(chord(D, "sus4")), "xx0233");
    // No good open shape: a barre
    assertEquals(frets(chord(F)), "133211");
    assertEquals(frets(chord(B, "m")), "x24432");
    assertEquals(frets(chord(Bb)), "x13331");
});

Deno.test("shapes: every chord in every key gets a playable shape with its root in the bass", () => {
    for (const tpl of chordTemplates) {
        for (let root = 0; root < 12; root++) {
            const c = chord(root, tpl.suffix);
            const shape = standardShape(c);
            assert(shape !== null, `no shape for root ${root} ${tpl.suffix}`);
            const { frets: f, fingers } = shape!;
            const bass = f.findIndex((x) => x !== null);
            assertEquals(mod12(STANDARD_TUNING[bass] + (f[bass] as number)), root, `bass of root ${root} ${tpl.suffix}`);
            // Four fingers at most, and a hand can reach it
            assert(new Set(fingers.filter((x) => x !== null)).size <= 4, `fingers for root ${root} ${tpl.suffix}`);
            const fretted = f.filter((x): x is number => x !== null && x > 0);
            if (fretted.length) {
                assert(Math.max(...fretted) - Math.min(...fretted) <= 4, `reach for root ${root} ${tpl.suffix}`);
            }
            // Nothing silent in the middle of the chord
            const sounding = f.map((x, i) => (x === null ? -1 : i)).filter((i) => i >= 0);
            for (let i = sounding[0]; i <= sounding[sounding.length - 1]; i++) {
                assert(f[i] !== null, `gap in root ${root} ${tpl.suffix}`);
            }
        }
    }
});

Deno.test("shell voicings: root position, 1st and 2nd inversion on D-G-B, each at its own lowest position", () => {
    // C: the root is high up on the D string, the inversions sit lower down. That is expected.
    assertEquals(shell(chord(C)), [[10, 9, 8], [2, 0, 1], [5, 5, 5]]);
    assertEquals(shell(chord(G)), [[5, 4, 3], [9, 7, 8], [0, 0, 0]]);
    assertEquals(shell(chord(G, "7")), [[5, 4, 6], [9, 10, 8], [3, 0, 0]]); // root, 3rd, flat 7th
    const names = shellVoicings(chord(C)).map((v) => v.voices.map((x) => x.role));
    assertEquals(names, [[1, 3, 5], [3, 5, 1], [5, 1, 3]]);
});

Deno.test("shell voicings: the chart starts at the nut only for an open-position voicing", () => {
    const bases = (c: ReturnType<typeof chord>) => shellVoicings(c).map((v) => v.base);
    // C: root at 10-9-8, then 2-0-1 (open string, so from the nut), then 5-5-5
    assertEquals(bases(chord(C)), [8, 1, 5]);
    // B 2nd inversion is 4-4-4: no open string, so the chart is drawn from fret 4 and says so
    assertEquals(shell(chord(B))[2], [4, 4, 4]);
    assertEquals(bases(chord(B))[2], 4);
});

Deno.test("shell voicings: they can be ordered from the nut up the neck instead of by inversion", () => {
    // C on D-G-B: root position at 10-9-8, 1st inversion at 2-0-1, 2nd inversion at 5-5-5
    const voicings = shellVoicings(chord(C));
    assertEquals(voicings.map((v) => v.inversion), [0, 1, 2]); // inversion order, as generated
    assertEquals(voicings.map(shellPosition), [8, 1, 5]);
    assertEquals(byPosition(voicings).map((v) => v.inversion), [1, 2, 0]); // lowest fret first
    // The original is left alone
    assertEquals(voicings.map((v) => v.inversion), [0, 1, 2]);
    // All-open voicings come first (G's 2nd inversion is 0-0-0)
    assertEquals(byPosition(shellVoicings(chord(G)))[0].inversion, 2);
});

Deno.test("shell voicings: the three strings can shift up or down", () => {
    assertEquals(shell(chord(C), 3), [[5, 5, 3], [9, 8, 8], [0, 1, 0]]); // G-B-E
    assertEquals(shell(chord(C), 1), [[3, 2, 0], [7, 5, 5], [10, 10, 9]]); // A-D-G
    // Each voicing really is on the strings asked for
    assertEquals(shellVoicings(chord(C), STANDARD_TUNING, 3)[0].voices.map((v) => v.string), [3, 4, 5]);
});

Deno.test("shell voicings: altered tones are flagged, and the notes are the chord's", () => {
    const am = shellVoicings(chord(A, "m"))[0];
    assertEquals(am.voices.map((v) => [v.role, v.alteration]), [[1, 0], [3, 1], [5, 0]]); // the third is flat
    const g7 = shellVoicings(chord(G, "7"))[0];
    assertEquals(g7.voices.map((v) => [v.role, v.alteration]), [[1, 0], [3, 0], [7, 1]]); // flat seventh
    // A power chord is root, 5th, octave
    assertEquals(shellTones(chord(E, "5")), [0, 7, 12]);
    assertEquals(shellVoicings(chord(E, "5")).length, 2);
});

Deno.test("shell voicings: every chord in every key has them, rising in pitch and within reach", () => {
    for (const tpl of chordTemplates) {
        for (let root = 0; root < 12; root++) {
            for (const low of [0, 1, 2, 3]) {
                const voicings = shellVoicings(chord(root, tpl.suffix), STANDARD_TUNING, low);
                // The usual chords get every inversion on every set of strings. Tight clusters (maj7, m7, add9, madd9)
                // can have an inversion that no hand could play on some strings, and that one is left out.
                const clusters = ["maj7", "m7", "add9", "madd9"];
                const expected = tpl.suffix === "5" ? 2 : clusters.includes(tpl.suffix) ? 1 : 3;
                assert(voicings.length >= expected, `root ${root} ${tpl.suffix} on strings from ${low}: ${voicings.length}`);
                for (const v of voicings) {
                    const pitches = v.voices.map((x) => STANDARD_TUNING[x.string] + x.fret);
                    assert(pitches[0] < pitches[1] && pitches[1] < pitches[2], `rising: root ${root} ${tpl.suffix}`);
                    const fretted = v.voices.map((x) => x.fret).filter((x) => x > 0);
                    if (fretted.length) {
                        assert(Math.max(...fretted) - Math.min(...fretted) <= 4, `reach: root ${root} ${tpl.suffix}`);
                    }
                }
            }
        }
    }
});

Deno.test("shapes: another tuning gives shapes for that tuning", () => {
    // Open G (D G D G B D): a G chord is every string open, except that the lowest string is a D, not the root,
    // so the shape leaves it out and keeps G in the bass
    const openG = [38, 43, 50, 55, 59, 62];
    const shape = standardShape(chord(G), openG)!;
    assertEquals(shape.frets, [null, 0, 0, 0, 0, 0]);
});
