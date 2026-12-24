import { bestChord, type ChordGuess, chordFit, chordName, type ChordSlice, type ChordSymbol, isDiatonic, romanNumeral, type Slice } from "./chords.ts";
import { analyzeKeys, type KeyAnalysis, type KeySegment, segmentAtBar } from "./key.ts";
import { recentreKey } from "./recentre.ts";
import { keyUsesFlats, mod12, type Mode } from "./pitch.ts";

/**
 * The parts of alphaTab's score model the analysis reads. Described here instead
 * of imported so this code has no browser or alphaTab dependency (and so it can
 * be tested, and run on the server later, with plain objects).
 */
export interface ScoreLike {
    masterBars: {
        start: number;
        timeSignatureNumerator: number;
        timeSignatureDenominator: number;
        calculateDuration?: () => number;
    }[];
    tracks: {
        name: string;
        staves: {
            isPercussion: boolean;
            tuning?: number[];
            bars: {
                keySignature?: number;
                keySignatureType?: number;
                voices: {
                    beats: {
                        playbackStart: number;
                        playbackDuration: number;
                        notes: { realValue: number; isDead?: boolean }[];
                    }[];
                }[];
            }[];
        }[];
    }[];
}

export interface BarInfo {
    index: number;
    /** Linear tick where the bar starts (repeats are not unrolled) */
    start: number;
    ticks: number;
    ticksPerBeat: number;
}

export interface ChordRegion {
    /** Linear ticks, [startTick, endTick) */
    startTick: number;
    endTick: number;
    startBar: number;
    endBar: number;
    /** null for a rest in every part */
    chord: ChordSymbol | null;
    /** "F♯m7", "C5", "G/B"; "N.C." for a rest */
    name: string;
    /** In the key of the section it falls in, e.g. "vi" */
    roman: string | null;
    /** Every note of the chord is in that key's scale */
    diatonic: boolean;
    confidence: number;
    /** Index into key.segments */
    keySegment: number;
}

export interface Analysis {
    bars: BarInfo[];
    key: KeyAnalysis;
    chords: ChordRegion[];
    /** The key signature written in the file, when it has one */
    declaredKey: { tonic: number; mode: Mode } | null;
    /** Names of the parts that were analysed (drums are skipped) */
    tracksUsed: string[];
    /** What each analysed part was taken to be */
    partRoles: { name: string; role: PartRole }[];
    /** The cross-check was on and there are both backing and melody parts to compare */
    crossCheckPossible: boolean;
}

/** Backing parts carry the harmony; melody parts (solos, vocals) mostly pass through it. */
export type PartRole = "backing" | "melody";

export interface AnalyzeOptions {
    /** Pick which tracks to analyse; defaults to every pitched track */
    includeTrack?: (track: ScoreLike["tracks"][number], index: number) => boolean;
    /** Cross-check an unclear key against the backing parts (default on) */
    crossCheckKey?: boolean;
}

/** Notes per beat, on average, above which a part is playing chords even if its name says lead */
const CHORDAL_POLYPHONY = 3;

const MELODY_NAME = /vocal|voice|sing|lead|solo|melod|flute|sax|violin|trumpet|clarinet|oboe|ocarina/i;
const BACKING_NAME = /bass|piano|keys|keyboard|organ|rhodes|harpsichord|string|pad|ensemble|choir|rhythm|chord|acoustic/i;

/**
 * Tell backing parts from melody parts. What a part actually plays decides first
 * (chords are backing, a low register is bass), then its name, then how chordal it is.
 */
function measurePart(track: ScoreLike["tracks"][number]): { beats: number; polyphony: number; median: number } {
    let beats = 0;
    let notes = 0;
    const pitches: number[] = [];
    for (const staff of track.staves) {
        for (const bar of staff.bars) {
            for (const voice of bar.voices) {
                for (const beat of voice.beats) {
                    if (beat.notes.length > 0) {
                        beats++;
                        notes += beat.notes.length;
                        for (const note of beat.notes) {
                            pitches.push(note.realValue);
                        }
                    }
                }
            }
        }
    }
    pitches.sort((a, b) => a - b);
    return { beats, polyphony: beats > 0 ? notes / beats : 0, median: pitches[pitches.length >> 1] ?? 0 };
}

/** A bass part: named for it, or living in the bass register. Its low notes are the roots. */
export function isBassPart(track: ScoreLike["tracks"][number]): boolean {
    const { beats, median } = measurePart(track);
    return beats > 0 && (/bass/i.test(track.name) || median < 45);
}

export function classifyPart(track: ScoreLike["tracks"][number]): PartRole {
    const { beats, polyphony } = measurePart(track);
    if (beats === 0) {
        return "melody";
    }
    if (isBassPart(track) || polyphony >= 2) {
        return "backing";
    }
    if (MELODY_NAME.test(track.name)) {
        return "melody";
    }
    if (BACKING_NAME.test(track.name)) {
        return "backing";
    }
    return polyphony >= 1.5 ? "backing" : "melody";
}

/** Sung melody is mostly passing notes over the harmony, so it counts for less. */
function trackWeight(name: string): number {
    return /vocal|voice|sing|lead\s*vox/i.test(name) ? 0.5 : 1;
}

/**
 * Chords are judged on slices of half a beat. A whole beat would blend a chord
 * that changes on the "and" with the one before it (A + C looks like Am7).
 */
const SLICES_PER_BEAT = 2;

/**
 * Notes below this (C3) count for a fifth when judging a chord's quality: a walking
 * bass line passes through notes (F♯ under an A chord) that are not part of the
 * chord. The bass still decides the root through the slice's bass note.
 */
const LOW_NOTE = 48;
const LOW_NOTE_WEIGHT = 0.2;
/** Standard tuning's top string (E4): a staff tuned below it is sharpened back before a note counts as low */
const STANDARD_TOP_STRING = 64;

/** In a lead part that sits over a backing part, the lead's notes count this much for the harmony. */
const MELODY_CHORD_WEIGHT = 0.5;

/**
 * A chord chart gives a bar one chord, or two when the change is clear. A bar is split at the half
 * only if both halves are clearly a chord of their own and two chords explain the bar this much
 * better than one does. Runs, licks and ornaments never get a chord of their own.
 */
const SPLIT_GAIN = 0.12;
/** Two chords on the same root where one is a suspension (Dsus4 then D) need much less to split a bar, since the bass never moves */
const SUSPENSION_SPLIT_GAIN = 0.03;
const isSus = (c: ChordSymbol) => c.suffix === "sus4" || c.suffix === "sus2";
function suspensionResolves(a: ChordSymbol, b: ChordSymbol): boolean {
    return a.root === b.root && isSus(a) !== isSus(b);
}
const CLEAR_FIT = 0.6;
const MIN_PART_SLICES = 3;
/** A bar with less than this share of a typical bar's sound is too thin to judge: it keeps the chord before. */
const SPARSE_SHARE = 0.2;

/**
 * Single notes are less reliable harmony than stacked ones: a strum is a chord, a run is a lick.
 * Applies to every part except bass, whose single notes are the roots.
 */
const LICK_WEIGHT = 0.5;
const LONG_LICK_WEIGHT = 0.8; // a single note held for a beat or more is a target note, not a flourish
const DYAD_WEIGHT = 0.8;

/**
 * The backing parts have to make up at least this share of the sound in a stretch for their say on the
 * chord to count. Below that they are only a few stray notes and the lead decides.
 */
const BACKING_PRESENT = 0.3;

/** The backing parts' chord has to fit the full mix within this of the best chord for the full mix. */
const BACKING_TOLERANCE = 0.08;

/** A note that is still ringing from an earlier slice counts for this much of a fresh one. */
const SUSTAIN_WEIGHT = 0.4;

/** Quarter note = 960 ticks. Compound time (6/8, 9/8, 12/8) counts in dotted quarters. */
function ticksPerBeat(numerator: number, denominator: number): number {
    const base = (960 * 4) / denominator;
    return denominator === 8 && numerator > 3 && numerator % 3 === 0 ? base * 3 : base;
}

function declaredKeyOf(score: ScoreLike): Analysis["declaredKey"] {
    const bar = score.tracks[0]?.staves[0]?.bars[0];
    if (!bar || bar.keySignature === undefined) {
        return null;
    }
    // Sharps/flats count -> major tonic (C=0, G=1 sharp, F=1 flat ...); minor is three semitones lower
    const majorTonic = mod12(bar.keySignature * 7);
    return bar.keySignatureType === 1 ? { tonic: mod12(majorTonic - 3), mode: "minor" } : { tonic: majorTonic, mode: "major" };
}

/** How much a slice counts when judging a bar's chord: downbeats carry the harmony, off-beat bits are mostly passing notes. */
function metricalWeight(sliceInBar: number, beatsInBar: number): number {
    const beat = Math.floor(sliceInBar / SLICES_PER_BEAT);
    const offBeat = sliceInBar % SLICES_PER_BEAT !== 0;
    const strength = beat === 0 ? 1.6 : beatsInBar >= 4 && beat === Math.floor(beatsInBar / 2) ? 1.3 : 1;
    return strength * (offBeat ? 0.85 : 1);
}

/** Pool several slices into one, each counted at its own weight. */
function pool(slices: Slice[], weights: number[]): Slice {
    const total = new Array(12).fill(0);
    const bassVotes = new Array(12).fill(0);
    let fromPartVotes = 0;
    slices.forEach((slice, i) => {
        let sliceTotal = 0;
        for (let pc = 0; pc < 12; pc++) {
            total[pc] += slice.weights[pc] * weights[i];
            sliceTotal += slice.weights[pc];
        }
        if (slice.bass >= 0) {
            bassVotes[slice.bass] += sliceTotal * weights[i];
            if (slice.bassFromPart) {
                fromPartVotes += sliceTotal * weights[i];
            }
        }
    });
    let bass = -1;
    let top = 0;
    let all = 0;
    for (let pc = 0; pc < 12; pc++) {
        all += bassVotes[pc];
        if (bassVotes[pc] > top) {
            top = bassVotes[pc];
            bass = pc;
        }
    }
    return { weights: total, bass, bassShare: all > 0 ? top / all : 0, bassFromPart: all > 0 && fromPartVotes / all >= 0.5 };
}

const sameType = (a: ChordSymbol | null | undefined, b: ChordSymbol | null | undefined) => !!a && !!b && a.root === b.root && a.suffix === b.suffix;

/**
 * One chord per bar, or two when the change is clear. The chord is judged on the whole bar (downbeats
 * and held notes count most), so a run that wanders through the scale cannot invent chords.
 */
/** What decided a chord: the backing parts agreed with the lead, the backing parts alone, or only the lead was playing. */
type Source = "agree" | "backing" | "lead";
type Judged = ChordGuess & { source: Source };

function chordsPerBar(
    bars: BarInfo[],
    slices: Slice[],
    backingSlices: Slice[],
    first: number[],
    count: number[],
    keyOfBar: (bar: number) => { tonic: number; mode: Mode } | null,
    backingExists: boolean,
): ChordSlice[] {
    const out: ChordSlice[] = slices.map((_, slice) => ({ slice, chord: null, confidence: 0 }));
    const soundOf = (s: Slice) => s.weights.reduce((a, b) => a + b, 0);
    const barSound = bars.map((_, b) => slices.slice(first[b], first[b] + count[b]).reduce((sum, s) => sum + soundOf(s), 0));
    const loud = barSound.filter((t) => t > 0).sort((a, b) => a - b);
    const typical = loud.length > 0 ? loud[loud.length >> 1] : 0;

    const fill = (from: number, to: number, guess: Judged | null, carry?: ChordSymbol) => {
        // How much to trust it: the margin over the runner-up, more when the backing parts agree, less when
        // only a lead part is playing over a song that otherwise has backing
        let confidence = 0.3;
        if (guess) {
            const base = Math.min(1, Math.max(0, guess.margin / 0.15));
            confidence = guess.source === "agree" ? Math.min(1, base + 0.3) : guess.source === "lead" && backingExists ? base * 0.7 : base;
        }
        for (let i = from; i < to; i++) {
            out[i] = { slice: i, chord: guess ? guess.chord : (carry ?? null), confidence };
        }
    };

    let previous: ChordSymbol | null = null;
    for (const bar of bars) {
        const start = first[bar.index];
        const n = count[bar.index];
        const parts = slices.slice(start, start + n);
        const backParts = backingSlices.slice(start, start + n);
        const beats = Math.max(1, Math.round(bar.ticks / bar.ticksPerBeat));
        const weights = parts.map((_, i) => metricalWeight(i, beats));
        const key = keyOfBar(bar.index);

        // One stretch of the bar: what do all the parts say, and what do the backing parts say on their own?
        // Guitar licks are not reliable, so where the backing parts play a chord, they win.
        const judge = (from: number, to: number, prior: ChordSymbol | null): Judged | null => {
            const w = weights.slice(from, to);
            const everything = pool(parts.slice(from, to), w);
            const all = bestChord(everything, prior, key);
            if (!all) {
                return null;
            }
            const backing = pool(backParts.slice(from, to), w);
            if (soundOf(backing) < BACKING_PRESENT * soundOf(everything)) {
                return { ...all, source: "lead" };
            }
            const own = bestChord(backing, prior, key);
            // A lone bass line (one pitch class) names the root but not the chord, and the root already counts above
            if (!own || own.fit < CLEAR_FIT || own.pitchClasses < 2) {
                return { ...all, source: "lead" };
            }
            // The backing parts settle an ambiguity; they don't overrule a clearly better reading of everything played
            if (chordFit(everything, own.chord) < all.fit - BACKING_TOLERANCE) {
                return { ...all, source: "lead" };
            }
            return { ...own, source: own.chord.root === all.chord.root ? "agree" : "backing" };
        };

        const whole = judge(0, n, previous);
        if (!whole) {
            continue; // nobody plays: N.C.
        }
        // Too thin to judge (a single stray note): carry on with the chord before
        if (previous && barSound[bar.index] < SPARSE_SHARE * typical) {
            fill(start, start + n, null, previous);
            continue;
        }

        // Would two chords explain the bar clearly better than one?
        let segments: { from: number; to: number; guess: Judged }[] = [{ from: 0, to: n, guess: whole }];
        const half = Math.round(n / 2);
        if (half >= MIN_PART_SLICES && n - half >= MIN_PART_SLICES) {
            const a = judge(0, half, previous);
            const b = a ? judge(half, n, a.chord) : null;
            if (a && b && !sameType(a.chord, b.chord) && a.fit >= CLEAR_FIT && b.fit >= CLEAR_FIT && a.pitchClasses >= 2 && b.pitchClasses >= 2) {
                const split = (half * a.fit + (n - half) * b.fit) / n;
                if (split - whole.fit >= (suspensionResolves(a.chord, b.chord) ? SUSPENSION_SPLIT_GAIN : SPLIT_GAIN)) {
                    segments = [{ from: 0, to: half, guess: a }, { from: half, to: n, guess: b }];
                }
            }
        }

        for (const seg of segments) {
            fill(start + seg.from, start + seg.to, seg.guess);
        }
        previous = segments[segments.length - 1].guess.chord;
    }
    return out;
}

export function analyzeScore(score: ScoreLike, options: AnalyzeOptions = {}): Analysis {
    const include = options.includeTrack ?? (() => true);
    const tracks = score.tracks.filter((t, i) => !t.staves.every((s) => s.isPercussion) && include(t, i));

    const bars: BarInfo[] = score.masterBars.map((mb, index) => {
        const tpb = ticksPerBeat(mb.timeSignatureNumerator, mb.timeSignatureDenominator);
        return {
            index,
            start: mb.start,
            ticks: mb.calculateDuration?.() ?? tpb * mb.timeSignatureNumerator,
            ticksPerBeat: tpb,
        };
    });

    // One slice per half beat, in song order; remember where each one sits
    const slices: Slice[] = [];
    const backingSlices: Slice[] = [];
    const sliceAt: { bar: number; start: number; end: number }[] = [];
    const barHists: number[][] = bars.map(() => new Array(12).fill(0));
    const barFirstSlice: number[] = [];
    const barSliceCount: number[] = [];
    const backingHists: number[][] = bars.map(() => new Array(12).fill(0));
    const roles = tracks.map(classifyPart);
    const bassParts = tracks.map(isBassPart);
    const hasBassPart = bassParts.includes(true);
    // Parts that carry the harmony: bass, keys, strings, rhythm guitar. A lead guitar stays a lead even when it plays chords.
    // A part named "lead" that is nearly all full chords (three or more notes on a beat, as in a part strumming Dsus4 and
    // D) is playing harmony whatever it is called.
    const backsChords = tracks.map((t, i) => bassParts[i] || (roles[i] === "backing" && (!MELODY_NAME.test(t.name) || measurePart(t).polyphony >= CHORDAL_POLYPHONY)));
    const leadsOverBacking = roles.includes("backing") && roles.includes("melody");

    for (const bar of bars) {
        const sliceTicks = bar.ticksPerBeat / SLICES_PER_BEAT;
        const count = Math.max(1, Math.ceil(bar.ticks / sliceTicks));
        const first = slices.length;
        barFirstSlice.push(first);
        barSliceCount.push(count);
        const lowest: number[] = new Array(count).fill(Infinity);
        // For each slice, the bass note that sounds longest (a walking F#-A-F#-A under an A chord is on A)
        const heldBass: { pc: number; share: number; pitch: number }[] = Array.from({ length: count }, () => ({ pc: -1, share: 0, pitch: Infinity }));
        for (let i = 0; i < count; i++) {
            slices.push({ weights: new Array(12).fill(0), bass: -1 });
            backingSlices.push({ weights: new Array(12).fill(0), bass: -1 });
            sliceAt.push({ bar: bar.index, start: bar.start + i * sliceTicks, end: bar.start + Math.min(bar.ticks, (i + 1) * sliceTicks) });
        }

        for (const [trackIndex, track] of tracks.entries()) {
            const weight = trackWeight(track.name);
            const isBacking = roles[trackIndex] === "backing";
            const isBass = bassParts[trackIndex];
            for (const staff of track.staves) {
                // A song tuned down a semitone has its played C3 sounding at 47; the line for "low" is where the player's hand is
                const detune = staff.tuning?.length ? Math.min(3, Math.max(0, STANDARD_TOP_STRING - staff.tuning[0])) : 0;
                const staffBar = staff.bars[bar.index];
                if (!staffBar) {
                    continue;
                }
                for (const voice of staffBar.voices) {
                    for (const beat of voice.beats) {
                        if (beat.notes.length === 0) {
                            continue;
                        }
                        const from = beat.playbackStart;
                        const to = Math.min(bar.ticks, beat.playbackStart + beat.playbackDuration);
                        // A grace note can start before its bar: it counts from the bar's first slice
                        for (let i = Math.max(0, Math.floor(from / sliceTicks)); i < count; i++) {
                            const sliceFrom = i * sliceTicks;
                            const sliceTo = Math.min(bar.ticks, sliceFrom + sliceTicks);
                            const overlap = Math.min(to, sliceTo) - Math.max(from, sliceFrom);
                            if (overlap <= 0) {
                                if (sliceFrom >= to) {
                                    break;
                                }
                                continue;
                            }
                            const attacked = from >= sliceFrom && from < sliceTo;
                            const share = (overlap / (sliceTo - sliceFrom)) * (attacked ? 1 : SUSTAIN_WEIGHT);
                            for (const note of beat.notes) {
                                if (note.isDead) {
                                    continue;
                                }
                                const pc = mod12(note.realValue);
                                // A run is not a chord: a lead part's single notes count for less than stacked ones
                                // (A rhythm guitar picking single notes is arpeggiating its chord, not running a lick: only lead parts are discounted)
                                const stacking = backsChords[trackIndex] || beat.notes.length >= 3 ? 1 : beat.notes.length === 2 ? DYAD_WEIGHT : beat.playbackDuration >= bar.ticksPerBeat ? LONG_LICK_WEIGHT : LICK_WEIGHT;
                                const forChords = weight * stacking * (note.realValue + detune < LOW_NOTE && !isBass ? LOW_NOTE_WEIGHT : 1) * (leadsOverBacking && roles[trackIndex] === "melody" ? MELODY_CHORD_WEIGHT : 1);
                                slices[first + i].weights[pc] += share * forChords;
                                if (backsChords[trackIndex]) {
                                    backingSlices[first + i].weights[pc] += share * forChords;
                                }
                                barHists[bar.index][pc] += share * weight;
                                if (isBacking) {
                                    backingHists[bar.index][pc] += share * weight;
                                }
                                // Bass: the lowest note that really sounds in the slice, not a grace note
                                if (overlap / (sliceTo - sliceFrom) >= 0.35 && note.realValue < lowest[i]) {
                                    lowest[i] = note.realValue;
                                    slices[first + i].bass = pc;
                                }
                                // When there is a bass part, the note IT holds is the root, whatever the guitars do down low
                                if (isBass) {
                                    const held = heldBass[i];
                                    if (share > held.share + 1e-6 || (Math.abs(share - held.share) <= 1e-6 && note.realValue < held.pitch)) {
                                        held.pc = pc;
                                        held.share = share;
                                        held.pitch = note.realValue;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // With a bass part, its lowest note is the root: say so where it plays, and hand it to the backing view too
        for (let i = 0; i < count; i++) {
            if (hasBassPart && heldBass[i].pc >= 0) {
                slices[first + i].bass = heldBass[i].pc;
                slices[first + i].bassFromPart = true;
            }
            backingSlices[first + i].bass = slices[first + i].bass;
            backingSlices[first + i].bassFromPart = slices[first + i].bassFromPart;
        }
    }

    // The cross-check only means something when there are both kinds of part to compare
    const crossCheckPossible = (options.crossCheckKey ?? true) && roles.includes("backing") && roles.includes("melody");
    let key = analyzeKeys(barHists, {}, crossCheckPossible ? backingHists : undefined);
    const hasBacking = roles.includes("backing");
    let sliceChords = chordsPerBar(bars, slices, backingSlices, barFirstSlice, barSliceCount, (bar) => segmentAtBar(key, bar), hasBacking);

    // Notes alone cannot always say where the music is centred (F♯ Dorian is the notes of B major). Where another key
    // fits the notes better and the chords rest on it more, call the key that. The chords are then worked out again.
    const recentred = recentreKey(key, barHists, sliceChords.map((c) => c.chord?.root ?? -1), barFirstSlice, barSliceCount, sliceChords.map((c) => c.chord));
    if (recentred !== key) {
        key = recentred;
        sliceChords = chordsPerBar(bars, slices, backingSlices, barFirstSlice, barSliceCount, (bar) => segmentAtBar(key, bar), hasBacking);
    }

    // Merge slices into regions. A new region starts when the chord changes or a key section begins.
    const regions: ChordRegion[] = [];
    let pending: { slashVotes: Map<number, number>; sliceIdx: number[] } | null = null;

    const keyIndexOfBar = (bar: number) => {
        const seg = segmentAtBar(key, bar);
        return seg ? key.segments.indexOf(seg) : 0;
    };

    const finish = () => {
        if (!pending) {
            return;
        }
        const first = sliceChords[pending.sliceIdx[0]];
        const lastSlice = pending.sliceIdx[pending.sliceIdx.length - 1];
        let chord: ChordSymbol | null = null;
        if (first.chord) {
            // Most common slash bass across the slices (including "none")
            const [slashBass] = [...pending.slashVotes.entries()].sort((a, b) => b[1] - a[1])[0];
            chord = { root: first.chord.root, suffix: first.chord.suffix, slashBass };
        }
        const segIndex = keyIndexOfBar(sliceAt[pending.sliceIdx[0]].bar);
        const seg: KeySegment | undefined = key.segments[segIndex];
        const flats = seg ? keyUsesFlats(seg.tonic, seg.mode) : false;
        const confidence = pending.sliceIdx.reduce((sum, i) => sum + sliceChords[i].confidence, 0) / pending.sliceIdx.length;
        regions.push({
            startTick: sliceAt[pending.sliceIdx[0]].start,
            endTick: sliceAt[lastSlice].end,
            startBar: sliceAt[pending.sliceIdx[0]].bar,
            endBar: sliceAt[lastSlice].bar,
            chord,
            name: chord ? chordName(chord, flats) : "N.C.",
            roman: chord && seg ? romanNumeral(chord, seg.tonic, seg.mode) : null,
            diatonic: chord && seg ? isDiatonic(chord, seg.tonic, seg.mode) : true,
            confidence,
            keySegment: segIndex,
        });
        pending = null;
    };

    for (let i = 0; i < slices.length; i++) {
        const c = sliceChords[i].chord;
        const prev = pending ? sliceChords[pending.sliceIdx[0]].chord : null;
        const sameKeySection = pending ? keyIndexOfBar(sliceAt[pending.sliceIdx[0]].bar) === keyIndexOfBar(sliceAt[i].bar) : false;
        const sameChordType = pending !== null && ((!c && !prev) || (!!c && !!prev && c.root === prev.root && c.suffix === prev.suffix));
        if (pending && sameChordType && sameKeySection) {
            pending.sliceIdx.push(i);
        } else {
            finish();
            pending = { slashVotes: new Map(), sliceIdx: [i] };
        }
        const votes = pending!.slashVotes;
        const slash = c ? c.slashBass : -1;
        votes.set(slash, (votes.get(slash) ?? 0) + 1);
    }
    finish();

    return {
        bars,
        key,
        chords: regions,
        declaredKey: declaredKeyOf(score),
        tracksUsed: tracks.map((t) => t.name),
        partRoles: tracks.map((t, i) => ({ name: t.name, role: roles[i] })),
        crossCheckPossible,
    };
}

/** The chord region playing at a position (bar + ticks into the bar), or null before the first. */
export function chordAt(analysis: Analysis, bar: number, tickInBar: number): ChordRegion | null {
    const info = analysis.bars[bar];
    if (!info) {
        return null;
    }
    const tick = info.start + tickInBar;
    let lo = 0;
    let hi = analysis.chords.length - 1;
    let found: ChordRegion | null = null;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (analysis.chords[mid].startTick <= tick) {
            found = analysis.chords[mid];
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
}

/** One chord as it sounds inside one bar. */
export interface BarSegment {
    region: ChordRegion;
    /** Struck in an earlier bar and still sounding at the start of this one */
    continued: boolean;
    /** Beat where it starts, counted from 1 (2.5 = the "and" of beat 2) */
    at: number;
    /** How long it lasts inside the bar, in beats */
    beats: number;
}

/** Merge neighbours that share a root (Dsus4 -> D, Dadd9 -> D); the one that lasts longer names the pair. */
export function foldSameRoot(segments: BarSegment[]): BarSegment[] {
    const out: BarSegment[] = [];
    for (const seg of segments) {
        const prev = out[out.length - 1];
        if (prev && prev.region.chord && seg.region.chord && prev.region.chord.root === seg.region.chord.root) {
            const keep = seg.beats > prev.beats ? seg : prev;
            out[out.length - 1] = { ...keep, at: prev.at, beats: prev.beats + seg.beats, continued: prev.continued };
        } else {
            out.push(seg);
        }
    }
    return out;
}

/** Every chord that sounds in a bar, in time order, each with where it starts. */
export function barSegments(analysis: Analysis, bar: BarInfo, simplify: boolean): BarSegment[] {
    const end = bar.start + bar.ticks;
    const segments = analysis.chords
        .filter((r) => r.startTick < end && r.endTick > bar.start)
        .map((region) => {
            const from = Math.max(region.startTick, bar.start);
            const to = Math.min(region.endTick, end);
            return {
                region,
                continued: region.startTick < bar.start,
                at: (from - bar.start) / bar.ticksPerBeat + 1,
                beats: Math.max(0.25, (to - from) / bar.ticksPerBeat),
            };
        });
    return simplify ? foldSameRoot(segments) : segments;
}
