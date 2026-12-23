/**
 * The whole-song view for a part plan: one extra track whose bars are taken, bar by bar, from the track the plan names
 * for that bar. It is built by copying bars through alphaTab's JSON form, so the live score's other tracks are not
 * touched, and it is silent (its own MIDI channel, muted): the real tracks still make the sound.
 *
 * Each bar's staff lines and bar number are tinted with the colour of the part it came from, and the first bar of every
 * stretch carries the part's name, so the change is visible without shouting.
 */
import { shortPartName, trackForBar, type PartPlan } from "./parts.ts";

export const PARTS_TRACK_NAME = "Parts (whole song)";

// Muted hues that read on both light and dark pages; the first part is blue, like the Played badge
const PALETTE = ["#4c8dff", "#e8a33d", "#3fb97a", "#d36ab0", "#9a7bd8", "#4fb8c9"];

/** The colour for the nth part of a plan (in the order the plan first uses them) */
export const partColour = (order: number): string => PALETTE[order % PALETTE.length];

/** The colours of a plan's parts, by track index */
export function planColours(plan: PartPlan): Map<number, string> {
    const colours = new Map<number, string>();
    for (const seg of plan.segments) {
        if (!colours.has(seg.track)) {
            colours.set(seg.track, partColour(colours.size));
        }
    }
    return colours;
}

type Json = any;

// What has to match for one track's bar to be shown on another's staff and still mean the same notes
const sameStaff = (a: Json, b: Json): boolean =>
    JSON.stringify([a.capo, a.transpositionpitch, a.stringtuning]) === JSON.stringify([b.capo, b.transpositionpitch, b.stringtuning]);

/** A MIDI channel nothing in the score uses, or -1 */
function freeChannel(tracks: Json[]): number {
    const used = new Set<number>();
    for (const t of tracks) {
        used.add(t.playbackinfo?.primarychannel);
        used.add(t.playbackinfo?.secondarychannel);
    }
    for (let ch = 0; ch < 16; ch++) {
        if (ch !== 9 && !used.has(ch)) {
            return ch;
        }
    }
    return -1;
}

export interface PartsTrack {
    /** Index of the extra track in the score */
    index: number;
    /** Part colours by source track index */
    colours: Map<number, string>;
    /** Tracks that could not be shown as they are (a different tuning or capo): their bars show the first part instead */
    skipped: number[];
}

/**
 * Add the whole-song track for `plan` to `score`, or replace the one made earlier. `names` are the source tracks'
 * names, by track index. Returns null when it cannot be done (nothing to show, or no silent MIDI channel left).
 */
export function attachPartsTrack(alphaTab: any, score: any, plan: PartPlan, names: Map<number, string>, existing: number): PartsTrack | null {
    if (plan.segments.length === 0) {
        return null;
    }
    const realCount = existing >= 0 ? existing : score.tracks.length;
    const json: Json = JSON.parse(alphaTab.model.JsonConverter.scoreToJson(score));
    json.tracks.length = realCount;

    const baseIndex = trackForBar(plan, 0);
    const base = json.tracks[baseIndex];
    if (!base?.staves?.[0]) {
        return null;
    }
    const channel = freeChannel(json.tracks);
    if (channel < 0) {
        return null;
    }

    const barCount = base.staves[0].bars.length;
    const skipped = new Set<number>();
    const comp: Json = JSON.parse(JSON.stringify(base));
    comp.name = PARTS_TRACK_NAME;
    comp.shortname = "Parts";
    comp.playbackinfo = { ...comp.playbackinfo, primarychannel: channel, secondarychannel: channel, ismute: true, issolo: false };
    comp.staves[0].bars = Array.from({ length: barCount }, (_, b) => {
        const want = trackForBar(plan, b);
        const from = json.tracks[want];
        const fits = from?.staves?.[0]?.bars?.[b] && sameStaff(from.staves[0], base.staves[0]);
        if (want !== baseIndex && !fits) {
            skipped.add(want);
        }
        return JSON.parse(JSON.stringify((fits ? from : base).staves[0].bars[b]));
    });
    json.tracks.push(comp);

    const copy: any = alphaTab.model.JsonConverter.jsonToScore(JSON.stringify(json), score.settings ?? new alphaTab.Settings());
    const made = copy.tracks[realCount];

    // The copy was finished against its own score; a bar finds its master bar through its track's score, so moving
    // the track over is what points it at the live master bars
    made.score = score;
    made.index = realCount;
    if (existing >= 0) {
        score.tracks[realCount] = made;
    } else {
        score.tracks.push(made);
    }

    const colours = planColours(plan);
    const bars = made.staves[0].bars;
    let order = 0;
    let lastTrack = -1;
    bars.forEach((bar: any, b: number) => {
        const track = skipped.has(trackForBar(plan, b)) ? baseIndex : trackForBar(plan, b);
        const hex = colours.get(track) ?? PALETTE[0];
        bar.style = new alphaTab.model.BarStyle();
        const tint = alphaTab.model.Color.fromJson(hex);
        for (const el of [alphaTab.model.BarSubElement.GuitarTabsStaffLine, alphaTab.model.BarSubElement.GuitarTabsBarNumber, alphaTab.model.BarSubElement.StandardNotationStaffLine, alphaTab.model.BarSubElement.StandardNotationBarNumber]) {
            bar.style.colors.set(el, tint);
        }
        // The part's name on the first beat where it takes over
        if (track !== lastTrack) {
            const beat = bar.voices[0]?.beats[0];
            if (beat) {
                beat.text = shortPartName(names.get(track) ?? `Track ${track + 1}`);
                beat.style ??= new alphaTab.model.BeatStyle();
                beat.style.colors.set(alphaTab.model.BeatSubElement.Effects, tint);
            }
            lastTrack = track;
            order++;
        }
    });
    return { index: realCount, colours, skipped: [...skipped] };
}
