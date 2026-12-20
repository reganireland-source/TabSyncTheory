/**
 * Parts: which track the tab shows in each bar. A song often has a lead guitar, a rhythm guitar and a solo on yet
 * another track; a part plan says "show this one from bar 1, that one from bar 33, back to this one from bar 49".
 *
 * Everything here is pure: it works on a summary of the tracks (notes per bar, pitch per bar) so it can be tested
 * without alphaTab.
 */

export interface PartTrack {
    index: number;
    name: string;
    stringed: boolean;
    percussion: boolean;
    bass: boolean;
    /** MIDI program, which says what instrument it is (24 to 31 are guitars) */
    program: number;
    /** Notes sounding in each bar (0 for a bar of rests) */
    notes: number[];
    /** Sum of the MIDI pitches in each bar, so pitch / notes is the bar's average pitch */
    pitch: number[];
}

/** Show `track` from `fromBar` (0-based) until the next segment starts */
export interface PartSegment {
    fromBar: number;
    track: number;
}

export interface PartPlan {
    segments: PartSegment[];
}

export interface Suggestion {
    plan: PartPlan;
    /** Why, in plain words */
    why: string[];
}

// The parts a suggestion chooses between are guitars; a bass or a drum kit is a different job
// A part named solo wins in the bars it plays, however early another part starts
const NAME_SOLO = 6;
const NAME_LEAD = 2;
const NAME_RHYTHM = -1;
// A part that is playing at the very start of the song is what you pick up first
const STARTS_FIRST = 1.5;
const COVERAGE_WEIGHT = 0.5;
// A part with no label that plays a run of bars the main part is quiet or lower in is a solo
const SOLO_BY_MATERIAL = 3;
const SOLO_MAX_COVERAGE = 0.4;
const SOLO_MIN_BARS = 4;
const SOLO_MAX_GAP = 1;
// Shorter than this and a change is a fill, not a new part: it stays on the part it was on
const MIN_SEGMENT_BARS = 2;
// A better part resting for fewer bars than this, with another playing, does not hand over to it
const SHORT_REST_BARS = 6;

const nameRank = (name: string): number => {
    if (/\bsolo\b/i.test(name)) {
        return NAME_SOLO;
    }
    if (/\blead\b/i.test(name)) {
        return NAME_LEAD;
    }
    if (/\brhythm\b|\brhy\b|\bchords?\b/i.test(name)) {
        return NAME_RHYTHM;
    }
    return 0;
};

// A "lead" synth or a lead vocal is not a guitar: go by the instrument, or by the name saying so
const isGuitar = (t: PartTrack): boolean => (t.program >= 24 && t.program <= 31) || /guitar/i.test(t.name);

/**
 * Tracks are often named "Player | Gear | Part - Instrument". For display, just the part: "Lead Guitar".
 * The full name stays available as a tooltip.
 */
export function shortPartName(name: string): string {
    const part = name.split("|").pop()!.split(" - ")[0].trim();
    return part || name;
}

/** Minimal shape of what alphaTab gives us, so this file does not import it */
interface ScoreLike {
    masterBars: unknown[];
    tracks: {
        index: number;
        name?: string;
        shortName?: string;
        playbackInfo: { program: number };
        staves: {
            isPercussion?: boolean;
            tuning?: number[];
            bars: { voices: { beats: { isRest?: boolean; notes: { realValue: number; isDead?: boolean }[] }[] }[] }[];
        }[];
    }[];
}

/** Summarise each track of a score: how much it plays in each bar, and how high */
export function readPartTracks(score: ScoreLike, names: string[] = []): PartTrack[] {
    const barCount = score.masterBars.length;
    return score.tracks.map((track) => {
        const staff = track.staves[0];
        const notes = new Array<number>(barCount).fill(0);
        const pitch = new Array<number>(barCount).fill(0);
        for (const s of track.staves) {
            s.bars.forEach((bar, b) => {
                for (const voice of bar.voices) {
                    for (const beat of voice.beats) {
                        if (beat.isRest) {
                            continue;
                        }
                        for (const note of beat.notes) {
                            if (!note.isDead) {
                                notes[b]++;
                                pitch[b] += note.realValue;
                            }
                        }
                    }
                }
            });
        }
        const name = (names[track.index] ?? track.name ?? track.shortName ?? "").trim() || `Track ${track.index + 1}`;
        const program = track.playbackInfo.program;
        return {
            index: track.index,
            name,
            stringed: !staff?.isPercussion && (staff?.tuning?.length ?? 0) > 0,
            percussion: !!staff?.isPercussion,
            bass: /\bbass\b/i.test(name) || (program >= 32 && program <= 39),
            program,
            notes,
            pitch,
        };
    });
}

/** Tracks a part plan can show: anything that is not a drum kit and plays at least once */
export const selectable = (tracks: PartTrack[]): PartTrack[] => tracks.filter((t) => !t.percussion && t.notes.some((n) => n > 0));

/** Which track to show in a bar. Before the first segment, and for a plan with none, the first track. */
export function trackForBar(plan: PartPlan, bar: number, fallback = 0): number {
    let track = plan.segments[0]?.track ?? fallback;
    for (const seg of plan.segments) {
        if (seg.fromBar > bar) {
            break;
        }
        track = seg.track;
    }
    return track;
}

/** Tidy a plan someone edited: in order, one change per bar, starting at bar 1, no change to the same track twice */
export function normalisePlan(plan: PartPlan, barCount: number, validTracks?: number[]): PartPlan {
    const byBar = new Map<number, number>();
    for (const seg of plan.segments) {
        const bar = Math.round(seg.fromBar);
        if (bar >= 0 && bar < barCount && (!validTracks || validTracks.includes(seg.track))) {
            byBar.set(bar, seg.track);
        }
    }
    const sorted = [...byBar.entries()].sort((a, b) => a[0] - b[0]).map(([fromBar, track]) => ({ fromBar, track }));
    if (sorted.length === 0) {
        return { segments: [] };
    }
    if (sorted[0].fromBar !== 0) {
        sorted.unshift({ fromBar: 0, track: sorted[0].track });
    }
    return { segments: sorted.filter((seg, i) => i === 0 || seg.track !== sorted[i - 1].track) };
}

/** A plan as a list of lines: "Bars 1–32: Lead Guitar" */
export function describePlan(plan: PartPlan, tracks: { index: number; name: string }[], barCount: number): string[] {
    const nameOf = (i: number) => shortPartName(tracks.find((t) => t.index === i)?.name ?? `Track ${i + 1}`);
    return plan.segments.map((seg, i) => {
        const last = (plan.segments[i + 1]?.fromBar ?? barCount) - 1;
        const bars = last === seg.fromBar ? `Bar ${seg.fromBar + 1}` : `Bars ${seg.fromBar + 1}–${last + 1}`;
        return `${bars}: ${nameOf(seg.track)}`;
    });
}

/**
 * Suggest a plan from the names and the material. In each bar the part to show is the highest ranked of those playing:
 * a part called solo, then lead, then the rest, with rhythm last; the part that plays from the very first bar and the
 * one that plays most are favoured; and an unlabelled part that plays a run of bars higher up than the main part is
 * taken to be a solo. Changes shorter than two bars are ignored.
 */
export function suggestPlan(all: PartTrack[]): Suggestion | null {
    const barCount = Math.max(0, ...all.map((t) => t.notes.length));
    let guitars = selectable(all).filter((t) => !t.bass && t.stringed && isGuitar(t));
    if (guitars.length === 0) {
        // No guitar: whatever is not drums or bass, then anything that plays
        guitars = selectable(all).filter((t) => !t.bass);
    }
    if (guitars.length === 0) {
        guitars = selectable(all);
    }
    if (guitars.length === 0 || barCount === 0) {
        return null;
    }

    const firstBar = (t: PartTrack) => t.notes.findIndex((n) => n > 0);
    const earliest = Math.min(...guitars.map(firstBar));
    const coverage = (t: PartTrack) => t.notes.filter((n) => n > 0).length / barCount;
    const base = new Map(guitars.map((t) => [t.index, nameRank(t.name) + (firstBar(t) === earliest ? STARTS_FIRST : 0) + coverage(t) * COVERAGE_WEIGHT]));
    const ranked = [...guitars].sort((a, b) => base.get(b.index)! - base.get(a.index)! || a.index - b.index);
    // The main part is the one played most of the song, never a part that is only a solo
    const main = ranked.find((t) => nameRank(t.name) !== NAME_SOLO) ?? ranked[0];

    // Unlabelled parts that play a short, high run on top of (or instead of) the main part
    const bonus = new Map<number, Set<number>>();
    const soloLike: PartTrack[] = [];
    for (const t of guitars) {
        if (t === main || nameRank(t.name) !== 0 || coverage(t) > SOLO_MAX_COVERAGE) {
            continue;
        }
        const bars = soloBars(t, main);
        if (bars.size > 0) {
            bonus.set(t.index, bars);
            soloLike.push(t);
        }
    }

    const raw: (number | null)[] = Array.from({ length: barCount }, (_, b) => {
        let best: PartTrack | null = null;
        let bestScore = -Infinity;
        for (const t of guitars) {
            if ((t.notes[b] ?? 0) === 0) {
                continue;
            }
            const score = base.get(t.index)! + (bonus.get(t.index)?.has(b) ? SOLO_BY_MATERIAL : 0);
            if (score > bestScore) {
                best = t;
                bestScore = score;
            }
        }
        return best?.index ?? null;
    });

    // Rests carry the previous part on; the opening rests take whichever part plays first
    const firstPlayed = raw.find((x) => x !== null) ?? main.index;
    const filled: number[] = [];
    raw.forEach((x, b) => filled.push(x ?? (b === 0 ? firstPlayed : filled[b - 1])));

    // A short stretch on a lower ranked part between two stretches of the same higher ranked one is the higher part
    // resting, not a new part: stay on the higher one
    const segments = smooth(filled);
    const kept = segments.filter((seg, i) => {
        const prev = segments[i - 1];
        const next = segments[i + 1];
        const length = (next?.fromBar ?? barCount) - seg.fromBar;
        return !(prev && next && prev.track === next.track && length < SHORT_REST_BARS && (base.get(prev.track) ?? 0) > (base.get(seg.track) ?? 0));
    });
    const plan = normalisePlan({ segments: kept }, barCount);

    const why: string[] = [];
    const startsOn = plan.segments[0] ? guitars.find((t) => t.index === plan.segments[0].track) : undefined;
    if (startsOn) {
        why.push(`${shortPartName(startsOn.name)} is playing from bar ${firstBar(startsOn) + 1}, so it starts there.`);
    }
    for (const seg of plan.segments.slice(1)) {
        const t = guitars.find((g) => g.index === seg.track);
        if (!t) {
            continue;
        }
        const label = nameRank(t.name) === NAME_SOLO ? "is named as a solo" : soloLike.includes(t) ? "plays a short run higher up, which reads as a solo" : nameRank(t.name) === NAME_LEAD ? "is the lead part" : "takes over from here";
        why.push(`${shortPartName(t.name)} ${label} (bar ${seg.fromBar + 1}).`);
    }
    return { plan, why };
}

/** Bars in which a sparse part looks like a solo: a run of at least four bars, higher than the main part there */
function soloBars(t: PartTrack, main: PartTrack): Set<number> {
    const bars = new Set<number>();
    const active = t.notes.map((n, b) => (n > 0 ? b : -1)).filter((b) => b >= 0);
    let run: number[] = [];
    const flush = () => {
        if (run.length >= SOLO_MIN_BARS) {
            const mean = (part: PartTrack, list: number[]) => {
                const n = list.reduce((s, b) => s + part.notes[b], 0);
                return n === 0 ? null : list.reduce((s, b) => s + part.pitch[b], 0) / n;
            };
            const mine = mean(t, run);
            const theirs = mean(main, run);
            // Where the main part is resting, anything is higher
            if (mine !== null && (theirs === null || mine > theirs)) {
                run.forEach((b) => bars.add(b));
            }
        }
        run = [];
    };
    for (const b of active) {
        if (run.length > 0 && b - run[run.length - 1] - 1 > SOLO_MAX_GAP) {
            flush();
        }
        run.push(b);
    }
    flush();
    return bars;
}

/** One track per bar -> segments, with changes shorter than MIN_SEGMENT_BARS folded into the part before */
function smooth(perBar: number[]): PartSegment[] {
    let runs: { from: number; to: number; track: number }[] = [];
    perBar.forEach((track, b) => {
        const last = runs[runs.length - 1];
        if (last && last.track === track) {
            last.to = b;
        } else {
            runs.push({ from: b, to: b, track });
        }
    });
    for (let changed = true; changed;) {
        changed = false;
        for (let i = 0; i < runs.length && runs.length > 1; i++) {
            const length = runs[i].to - runs[i].from + 1;
            if (length >= MIN_SEGMENT_BARS) {
                continue;
            }
            // Fold into the part before, or into the next one if this is the opening
            const into = i > 0 ? runs[i - 1] : runs[i + 1];
            into.from = Math.min(into.from, runs[i].from);
            into.to = Math.max(into.to, runs[i].to);
            runs = runs.filter((_, j) => j !== i);
            // Neighbours with the same track join up
            runs = runs.reduce((acc: typeof runs, r) => {
                const last = acc[acc.length - 1];
                if (last && last.track === r.track) {
                    last.to = r.to;
                } else {
                    acc.push(r);
                }
                return acc;
            }, []);
            changed = true;
            break;
        }
    }
    return runs.map((r) => ({ fromBar: r.from, track: r.track }));
}
