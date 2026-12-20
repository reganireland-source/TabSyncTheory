<script setup>
import { computed, ref, watch } from "vue";
import { barSegments } from "../theory/analyze.ts";
import { pcName } from "../theory/pitch.ts";
import { DEGREE_COLORS, OUTSIDE_COLOR } from "../theory/roles.ts";
import { shellVoicings, standardShape, STANDARD_TUNING, stringSetName } from "../theory/shapes.ts";
import ChordDiagram from "./ChordDiagram.vue";

const props = defineProps({
    analysis: { type: Object, default: null },
    // { bar, tick }: where playback is
    position: { type: Object, default: () => ({ bar: 0, tick: 0 }) },
    // Open strings of the song's tuning, lowest first (MIDI notes), or null when it isn't a six-string guitar
    songTuning: { type: Array, default: null },
    songTuningName: { type: String, default: "" },
    // "standard" or "song"
    tuningMode: { type: String, default: "standard" },
    // The lowest of the three strings the shell voicings use: 2 = D-G-B
    stringSet: { type: Number, default: 2 },
});
const emit = defineEmits(["seek", "update:stringSet", "update:tuningMode"]);

const CARD_W = 476;
const REPEAT_W = 60;
const REST_W = 76;
const GAP = 10;
const NOW_PAD = 16; // where the current bar sits, from the left edge
const AHEAD = 7; // bars after the current one that are drawn

const open = computed(() => (props.tuningMode === "song" && props.songTuning ? props.songTuning : STANDARD_TUNING));
const songIsStandard = computed(() => !props.songTuning || props.songTuning.every((p, i) => p === STANDARD_TUNING[i]));

const noteNames = Array.from({ length: 12 }, (_, pc) => pcName(pc, false));
const stringsLabel = computed(() => stringSetName(open.value, props.stringSet, noteNames));

const MARKS = ["", "♭", "♯", "♭♭"];

// What a note is called in words, for the tooltip: the colour says which number, the mark says how it's altered
const ROLE_WORDS = { 1: "root", 2: "9th (2nd)", 3: "3rd", 4: "11th (4th)", 5: "5th", 6: "13th (6th)", 7: "7th" };
const ALTERED_WORDS = { "3-1": "minor 3rd", "5-1": "flat 5th", "5-2": "augmented 5th", "7-1": "flat 7th", "7-3": "diminished 7th", "2-1": "flat 9th" };
function roleWords(voice) {
    return ALTERED_WORDS[`${voice.role}-${voice.alteration}`] ?? ROLE_WORDS[voice.role] ?? "not in the chord";
}

function dotFor(voice) {
    return {
        color: voice.role ? DEGREE_COLORS[voice.role - 1] : OUTSIDE_COLOR,
        label: `${MARKS[voice.alteration]}${voice.role ?? ""}`,
        words: roleWords(voice),
    };
}

/** A shell voicing as the arrays the diagram draws: only its three strings have anything on them. */
function shellProps(v) {
    const frets = new Array(open.value.length).fill(null);
    const notes = new Array(open.value.length).fill(null);
    for (const voice of v.voices) {
        frets[voice.string] = voice.fret;
        notes[voice.string] = dotFor(voice);
    }
    // The roles again as a line under the chart, lowest string first, so "1 ♭3 5" can be read straight off
    return { frets, notes, base: v.base, roles: v.voices.map(dotFor) };
}

function beatLabel(at) {
    const whole = Math.floor(at + 1e-6);
    const frac = at - whole;
    return `${whole}${frac > 0.7 ? "¾" : frac > 0.4 ? "½" : frac > 0.2 ? "¼" : ""}`;
}

const currentBar = computed(() => props.position.bar);

// The strip is re-based whenever the bar changes (the new current bar becomes position 0 and the offset resets).
// Both happen at once so the content doesn't move, but only if the offset jumps too: animating that reset would
// make everything slide back and forth. So the glide is switched off for the frame that re-bases.
const glide = ref(true);
watch(currentBar, () => {
    glide.value = false;
    requestAnimationFrame(() => requestAnimationFrame(() => (glide.value = true)));
});

function cardFor(seg) {
    const chord = { root: seg.region.chord.root, suffix: seg.region.chord.suffix, slashBass: -1 }; // the chord, not the tab's voicing
    const shells = shellVoicings(chord, open.value, props.stringSet).map((v) => ({
        ...shellProps(v),
        label: chord.suffix === "5" && v.inversion === 1 ? "5th in bass" : ["Root", "1st inv.", "2nd inv."][v.inversion],
    }));
    return { kind: "chord", seg, standard: standardShape(chord, open.value), shells };
}

// The current bar and the ones after it, side by side. A bar holding two chords is just wider.
const columns = computed(() => {
    if (!props.analysis || props.analysis.bars.length === 0) {
        return [];
    }
    const { bars } = props.analysis;
    const first = Math.min(currentBar.value, bars.length - 1);
    const out = [];
    let x = 0;
    for (let b = first; b < Math.min(bars.length, first + 1 + AHEAD); b++) {
        const segments = barSegments(props.analysis, bars[b], true);
        const isCurrent = b === first;
        let cards;
        if (!isCurrent && segments.length === 1 && segments[0].continued) {
            cards = [{ kind: "repeat" }]; // same chord as the bar before
        } else {
            // A chord carried over from the bar before has its card already, except in the current bar where it is what's sounding
            cards = segments.filter((s) => isCurrent || !s.continued).map((s) => (s.region.chord ? cardFor(s) : { kind: "rest", seg: s }));
        }
        if (cards.length === 0) {
            cards = [{ kind: "rest", seg: null }];
        }
        const widthOf = (c) => (c.kind === "chord" ? CARD_W : c.kind === "repeat" ? REPEAT_W : REST_W);
        const width = cards.reduce((w, c) => w + widthOf(c), 0) + GAP * (cards.length - 1);
        out.push({ bar: b, cards, x, width, start: bars[b].start, widthOf });
        x += width + GAP;
    }
    return out;
});

// How far through the current bar playback is, 0..1: the strip glides by that much of the bar's width
const progress = computed(() => {
    const bar = props.analysis?.bars[currentBar.value];
    return bar ? Math.min(1, Math.max(0, props.position.tick / bar.ticks)) : 0;
});
const offset = computed(() => {
    const first = columns.value[0];
    return first ? NOW_PAD - progress.value * (first.width + GAP) : NOW_PAD;
});

// The card that is sounding now, inside the current bar
const nowBeat = computed(() => {
    const bar = props.analysis?.bars[currentBar.value];
    return bar ? props.position.tick / bar.ticksPerBeat + 1 : 1;
});
function isNow(colIndex, card) {
    if (colIndex !== 0 || !card.seg) {
        return false;
    }
    return nowBeat.value >= card.seg.at - 1e-6 && nowBeat.value < card.seg.at + card.seg.beats - 1e-6;
}

function shift(by) {
    emit("update:stringSet", Math.min(3, Math.max(0, props.stringSet + by)));
}
</script>

<template>
    <div class="shapes-widget">
        <div class="controls">
            <div class="group" title="The three adjacent strings the shell voicings use">
                <span class="label">Shell strings</span>
                <button :disabled="stringSet <= 0" aria-label="Lower strings" @click="shift(-1)">‹</button>
                <span class="strings">{{ stringsLabel }}</span>
                <button :disabled="stringSet >= 3" aria-label="Higher strings" @click="shift(1)">›</button>
            </div>
            <div class="group" v-if="songTuning && !songIsStandard" role="group" aria-label="Tuning">
                <span class="label">Tuning</span>
                <button :class="{ on: tuningMode === 'standard' }" @click="emit('update:tuningMode', 'standard')">Standard</button>
                <button :class="{ on: tuningMode === 'song' }" @click="emit('update:tuningMode', 'song')">{{ songTuningName || "Song's" }}</button>
            </div>
            <span v-else class="note">Standard tuning</span>
        </div>

        <p v-if="!analysis" class="note pad">Analysing the tab…</p>
        <p v-else-if="analysis.chords.length === 0" class="note pad">No chords found.</p>

        <div v-else class="highway">
            <div class="strip" :class="{ glide }" :style="{ transform: `translateX(${offset}px)` }">
                <div
                    v-for="(col, ci) in columns"
                    :key="col.bar"
                    class="column"
                    :class="{ current: ci === 0 }"
                    :style="{ left: col.x + 'px', width: col.width + 'px' }"
                    @click="emit('seek', col.start)"
                >
                    <span class="bar-number">Bar {{ col.bar + 1 }}</span>
                    <div class="cards">
                        <template v-for="(card, i) in col.cards" :key="i">
                            <div v-if="card.kind === 'repeat'" class="repeat" title="Same chord as the bar before">%</div>
                            <div v-else-if="card.kind === 'rest'" class="rest">N.C.</div>
                            <div v-else class="card" :class="{ now: isNow(ci, card) }">
                                <header>
                                    <span class="name">{{ card.seg.region.name.replace(/\/.*/, "") }}</span>
                                    <span class="roman">{{ card.seg.region.roman }}</span>
                                    <span class="beat">{{ card.seg.continued ? "ringing" : "beat " + beatLabel(card.seg.at) }}</span>
                                </header>
                                <div class="diagrams">
                                    <figure>
                                        <ChordDiagram
                                            v-if="card.standard"
                                            :frets="card.standard.frets"
                                            :fingers="card.standard.fingers"
                                            :barre="card.standard.barre"
                                            :base="card.standard.base"
                                            :title="`${card.seg.region.name} chord chart`"
                                        />
                                        <div v-else class="missing">no shape</div>
                                        <figcaption>Chart</figcaption>
                                    </figure>
                                    <span class="divider"></span>
                                    <figure v-for="shell in card.shells" :key="shell.label">
                                        <ChordDiagram :frets="shell.frets" :notes="shell.notes" :base="shell.base" :title="`${card.seg.region.name} ${shell.label}`" />
                                        <figcaption>{{ shell.label }}</figcaption>
                                        <div class="roles">
                                            <span v-for="(r, i) in shell.roles" :key="i" :style="{ color: r.color }" :title="r.words">{{ r.label }}</span>
                                        </div>
                                    </figure>
                                </div>
                            </div>
                        </template>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.shapes-widget {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 8px 12px 6px;
}

.controls {
    flex: none;
    display: flex;
    align-items: center;
    gap: 22px;
    margin-bottom: 6px;
    font-size: 0.8rem;

    .group {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .label {
        opacity: 0.6;
        text-transform: uppercase;
        font-size: 0.68rem;
        letter-spacing: 0.06em;
    }

    .strings {
        min-width: 56px;
        text-align: center;
        font-weight: 600;
    }

    button {
        padding: 0 9px;
        border: 1px solid rgba(128, 128, 128, 0.45);
        border-radius: 5px;
        background: none;
        color: inherit;
        cursor: pointer;

        &:disabled {
            opacity: 0.3;
            cursor: default;
        }

        &.on {
            background: rgba(80, 160, 255, 0.3);
        }
    }
}

.note {
    font-size: 0.8rem;
    opacity: 0.6;

    &.pad {
        padding: 6px 2px;
    }
}

// The window onto the strip. The left edge fades so chords leave rather than being cut off.
.highway {
    flex: 1;
    min-height: 0;
    position: relative;
    overflow: hidden;
    mask-image: linear-gradient(to right, transparent 0, #000 22px);
}

.strip {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 0;
    // Position updates arrive a fraction of a beat apart; the transition turns them into a glide
    &.glide {
        transition: transform 0.35s linear;
    }
}

.column {
    position: absolute;
    top: 0;
    cursor: pointer;

    .bar-number {
        display: block;
        margin-bottom: 3px;
        font-size: 0.68rem;
        opacity: 0.5;
    }

    &.current .bar-number {
        opacity: 1;
        font-weight: 600;
        color: rgb(110, 175, 255);
    }
}

.cards {
    display: flex;
    gap: 10px;
    align-items: flex-start;
}

.card {
    width: 476px;
    padding: 6px 8px 4px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 8px;

    &.now {
        border-color: rgb(80, 160, 255);
        background: rgba(80, 160, 255, 0.14);
    }

    header {
        display: flex;
        align-items: baseline;
        gap: 10px;
        margin-bottom: 2px;

        .name {
            font-size: 1.5rem;
            font-weight: 700;
        }

        .roman {
            font-size: 0.95rem;
            opacity: 0.65;
        }

        .beat {
            margin-left: auto;
            font-size: 0.68rem;
            opacity: 0.5;
        }
    }
}

.diagrams {
    display: flex;
    align-items: flex-start;
    gap: 2px;

    figure {
        margin: 0;
        text-align: center;
    }

    figcaption {
        margin-top: -2px;
        font-size: 0.7rem;
        opacity: 0.65;
    }

    // The notes of a shell voicing, lowest string first, in their role colours
    .roles {
        display: flex;
        justify-content: center;
        gap: 8px;
        font-size: 0.92rem;
        font-weight: 700;

        span {
            cursor: help;
        }
    }

    .divider {
        align-self: stretch;
        width: 1px;
        margin: 6px 4px;
        background: rgba(128, 128, 128, 0.35);
    }

    .missing {
        width: 110px;
        padding-top: 40px;
        font-size: 0.7rem;
        opacity: 0.5;
    }
}

.repeat,
.rest {
    width: 100%;
    padding: 36px 0;
    text-align: center;
    border: 1px dashed rgba(128, 128, 128, 0.35);
    border-radius: 8px;
    font-size: 1.1rem;
    opacity: 0.5;
}
</style>
