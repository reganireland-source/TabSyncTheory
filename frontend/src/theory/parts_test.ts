import { assertEquals } from "jsr:@std/assert";
import { describePlan, normalisePlan, type PartTrack, shortPartName, suggestPlan, trackForBar } from "./parts.ts";

const BARS = 64;

/** A track that plays in the given bar ranges ([from, to] inclusive), 4 notes a bar around `pitch` */
function track(index: number, name: string, plays: [number, number][], pitch = 60, extra: Partial<PartTrack> = {}): PartTrack {
    const notes = new Array<number>(BARS).fill(0);
    const sum = new Array<number>(BARS).fill(0);
    for (const [from, to] of plays) {
        for (let b = from; b <= to; b++) {
            notes[b] = 4;
            sum[b] = 4 * pitch;
        }
    }
    return { index, name, stringed: true, percussion: false, bass: false, program: 25, notes, pitch: sum, ...extra };
}

const whole: [number, number][] = [[0, BARS - 1]];
const starts = (plan: { segments: { fromBar: number; track: number }[] }) => plan.segments.map((s) => `${s.fromBar}:${s.track}`).join(" ");

Deno.test("one guitar: it is the whole plan", () => {
    const s = suggestPlan([track(0, "Guitar", whole)])!;
    assertEquals(starts(s.plan), "0:0");
});

Deno.test("lead beats rhythm when both play the whole song", () => {
    const s = suggestPlan([track(0, "Rhythm Guitar", whole), track(1, "Lead Guitar", whole)])!;
    assertEquals(starts(s.plan), "0:1");
});

Deno.test("starts on the part that plays at the beginning, then moves to the lead when it comes in", () => {
    const s = suggestPlan([track(0, "Lead Guitar", [[8, 63]]), track(1, "Rhythm Guitar", [[0, 63]])])!;
    assertEquals(starts(s.plan), "0:1 8:0");
});

Deno.test("a track named solo takes over for its bars, then it goes back to the lead", () => {
    const s = suggestPlan([track(0, "Lead Guitar", whole), track(1, "Guitar Solo", [[32, 47]])])!;
    assertEquals(starts(s.plan), "0:0 32:1 48:0");
    assertEquals(describePlan(s.plan, [{ index: 0, name: "Lead Guitar" }, { index: 1, name: "Guitar Solo" }], BARS), ["Bars 1–32: Lead Guitar", "Bars 33–48: Guitar Solo", "Bars 49–64: Lead Guitar"]);
});

Deno.test("an unlabelled sparse part playing high is taken for a solo", () => {
    const s = suggestPlan([track(0, "Guitar 1", whole, 55), track(1, "Guitar 2", [[20, 29]], 76)])!;
    assertEquals(starts(s.plan), "0:0 20:1 30:0");
});

Deno.test("an unlabelled sparse part playing lower is not", () => {
    const s = suggestPlan([track(0, "Guitar 1", whole, 70), track(1, "Guitar 2", [[20, 29]], 50)])!;
    assertEquals(starts(s.plan), "0:0");
});

Deno.test("a one-bar fill does not cause a switch", () => {
    const s = suggestPlan([track(0, "Lead Guitar", [[0, 9], [11, 63]]), track(1, "Rhythm Guitar", whole)])!;
    assertEquals(starts(s.plan), "0:0");
});

Deno.test("bass and drums are not suggested", () => {
    const s = suggestPlan([
        track(0, "Drums", whole, 40, { percussion: true, stringed: false }),
        track(1, "Bass", whole, 35, { bass: true }),
        track(2, "Guitar", whole),
    ])!;
    assertEquals(starts(s.plan), "0:2");
});

Deno.test("nothing to suggest without notes", () => {
    assertEquals(suggestPlan([track(0, "Guitar", [])]), null);
});

Deno.test("a plan is tidied: ordered, from bar 1, no repeats", () => {
    const plan = normalisePlan({ segments: [{ fromBar: 10, track: 1 }, { fromBar: 4, track: 0 }, { fromBar: 20, track: 1 }, { fromBar: 99, track: 0 }] }, BARS);
    assertEquals(starts(plan), "0:0 10:1");
});

Deno.test("track for a bar", () => {
    const plan = { segments: [{ fromBar: 0, track: 2 }, { fromBar: 10, track: 5 }] };
    assertEquals([trackForBar(plan, 0), trackForBar(plan, 9), trackForBar(plan, 10), trackForBar(plan, 50)], [2, 2, 5, 5]);
});

Deno.test("a lead synth or vocal is not a guitar", () => {
    const s = suggestPlan([
        track(0, "Axl Rose | Lead Vocals - Lead 2 (sawtooth)", whole, 72, { program: 81 }),
        track(1, "Izzy | Rhythm Guitar (Left) - Overdriven Guitar", whole, 55, { program: 29 }),
    ])!;
    assertEquals(starts(s.plan), "0:1");
});

Deno.test("short names", () => {
    assertEquals(shortPartName("Slash | Kris Derrig Les Paul Standard | Lead Guitar - Distortion Guitar"), "Lead Guitar");
    assertEquals(shortPartName("Guitar 1"), "Guitar 1");
});

Deno.test("a lead resting for a few bars while the rhythm plays stays on the lead", () => {
    const s = suggestPlan([track(0, "Lead Guitar", [[0, 19], [25, 63]]), track(1, "Rhythm Guitar", whole)])!;
    assertEquals(starts(s.plan), "0:0");
});
