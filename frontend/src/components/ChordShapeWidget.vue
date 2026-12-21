<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { barSegments } from "../theory/analyze.ts";
import { pcName } from "../theory/pitch.ts";
import { DEGREE_COLORS, OUTSIDE_COLOR } from "../theory/roles.ts";
import { byPosition, shellVoicings, standardShape, STANDARD_TUNING, stringSetName } from "../theory/shapes.ts";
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
    // How the three shell shapes are ordered: "fret" (nearest the nut first) or "inversion" (root, 1st, 2nd)
    shellOrder: { type: String, default: "fret" },
});
const emit = defineEmits(["seek", "update:stringSet", "update:tuningMode", "update:shellOrder"]);

// The charts grow with the widget's height: a card is a chart and its shells side by side, drawn at `diagramScale`
// (476 px wide at 1.35). The rest of a card (its title, captions and note colours) takes a fixed height.
const CARD_CHROME = 100;
const CHART_HEIGHT = 101; // a chart's height in drawing units
const MIN_SCALE = 1.2;
const DEFAULT_SCALE = 1.7; // as big as the charts start, however tall the widget is
const ZOOM_MIN = 0.75;
const ZOOM_MAX = 2;
const ZOOM_KEY = "chord-shapes-zoom";
function savedZoom() {
    try {
        const z = Number(localStorage.getItem(ZOOM_KEY));
        return z >= ZOOM_MIN && z <= ZOOM_MAX ? z : 1;
    } catch {
        return 1;
    }
}
// 1 is the default size; more makes the charts bigger than the widget is tall, and it scrolls up and down
const zoom = ref(savedZoom());
function setZoom(value) {
    zoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
    try {
        localStorage.setItem(ZOOM_KEY, String(zoom.value));
    } catch { /* remembering the zoom is a nicety */ }
}
const highway = ref(null);
const highwayHeight = ref(0);
const highwayWidth = ref(0);
let observer = null;
watch(highway, (el) => {
    observer?.disconnect();
    if (el) {
        observer = new ResizeObserver(() => {
            highwayHeight.value = el.clientHeight;
            highwayWidth.value = el.clientWidth;
        });
        observer.observe(el);
    }
});
onBeforeUnmount(() => observer?.disconnect());
// In steps of 0.05, so dragging the widget's corner does not redraw every card on every pixel
const diagramScale = computed(() => {
    const fit = (highwayHeight.value - CARD_CHROME) / CHART_HEIGHT;
    const base = highwayHeight.value ? Math.min(DEFAULT_SCALE, Math.max(MIN_SCALE, Math.floor(fit * 20) / 20)) : DEFAULT_SCALE;
    return Math.round(base * zoom.value * 20) / 20;
});
// A card holds a chart and three shells side by side: four diagrams (89 drawing units wide each) plus the padding, tint
// and gaps around them. Narrower than this and the shells run under the next card.
const cardWidth = computed(() => Math.ceil(4 * 89 * diagramScale.value + 66));
const REST_W = 76;
const GAP = 10;
const pxPerBeat = computed(() => cardWidth.value / 4); // a chord held longer than a bar of four stays proportionally wider
const NOW_PAD = 16; // where the current position sits, from the left edge
const BEHIND = 1;
const AHEAD = 5; // cards drawn ahead; each is at least a card wide, which is more than a wide widget shows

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

// ---- The whole song as one strip --------------------------------------------------------------------
// Every chord is a card, laid out once with a fixed position. A chord that holds for several bars is one wide
// card ("held open") rather than a row of repeats, so nothing is rebuilt as a bar line passes: the strip just
// slides, and the only thing that changes is how far.

const bars = computed(() => props.analysis?.bars ?? []);

function barIndexAt(tick) {
    const list = bars.value;
    let lo = 0;
    let hi = list.length - 1;
    let found = 0;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].start <= tick) {
            found = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
}

const cards = computed(() => {
    if (!props.analysis || bars.value.length === 0) {
        return [];
    }
    // Where each chord begins. A chord carried over from the bar before is not a new card: the card that began it is still open.
    const starts = [];
    for (const bar of bars.value) {
        for (const seg of barSegments(props.analysis, bar, true)) {
            if (!seg.continued) {
                starts.push({ seg, tick: bar.start + (seg.at - 1) * bar.ticksPerBeat, bar: bar.index });
            }
        }
    }
    const last = bars.value[bars.value.length - 1];
    const songEnd = last.start + last.ticks;
    // A long hold is drawn only as wide as leaves the next chord in view beside it, so there is time to get ready for it
    const longest = Math.max(cardWidth.value, (highwayWidth.value || 1200) - NOW_PAD - GAP - cardWidth.value);
    let x = 0;
    return starts.map((s, i) => {
        const endTick = i + 1 < starts.length ? starts[i + 1].tick : songEnd;
        const beats = (endTick - s.tick) / bars.value[s.bar].ticksPerBeat;
        const isChord = !!s.seg.region.chord;
        const width = isChord ? Math.max(cardWidth.value, Math.min(longest, beats * pxPerBeat.value)) : REST_W;
        const card = { key: s.tick, kind: isChord ? "chord" : "rest", seg: s.seg, startTick: s.tick, endTick, startBar: s.bar, endBar: barIndexAt(endTick - 1), beats, x, width };
        x += width + GAP;
        return card;
    });
});

const currentTick = computed(() => {
    const bar = bars.value[props.position.bar];
    return bar ? bar.start + props.position.tick : 0;
});

const currentIndex = computed(() => {
    const list = cards.value;
    let lo = 0;
    let hi = list.length - 1;
    let found = 0;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].startTick <= currentTick.value) {
            found = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
});

// How far along the strip playback is: the current card's left edge plus the share of it already played
const scrollX = computed(() => {
    const card = cards.value[currentIndex.value];
    if (!card) {
        return 0;
    }
    const span = Math.max(1, card.endTick - card.startTick);
    const progress = Math.min(1, Math.max(0, (currentTick.value - card.startTick) / span));
    return card.x + progress * (card.width + GAP);
});

// The strip does not follow the music continuously, which keeps the chord being played where it can be read. The card at
// the left edge ("anchor") stays put until the current chord would run off the right edge, or playback goes back before
// it; then the current chord becomes the anchor and the strip slides once.
const anchorIndex = ref(0);
function settleAnchor() {
    const list = cards.value;
    const cur = list[currentIndex.value];
    if (!cur) {
        return;
    }
    const left = list[anchorIndex.value];
    const room = highwayWidth.value || 1200;
    if (!left || currentIndex.value < anchorIndex.value || cur.x + cur.width > left.x + room - NOW_PAD) {
        anchorIndex.value = currentIndex.value;
    }
}
watch([currentIndex, cards, highwayWidth], settleAnchor, { immediate: true });
const viewX = computed(() => cards.value[Math.min(anchorIndex.value, cards.value.length - 1)]?.x ?? 0);

// The song position hands over to the next bar a little before it has reached the end of the last one (the beat event
// that starts the new bar arrives ahead of the player's own position), so a fill paced to the chord's true end
// stops short. Each time a chord changes by playing on, how many ticks short the position ran out is noted, and the
// fill is paced to the end of the chord less that.
const MAX_LEAD = 0.4; // share of a chord the lead may be; more than this is a jump, not a handover
const endLead = ref(0);
let lastTick = null;
let lastIndex = -1;
let continuous = false;
watch(
    () => [currentIndex.value, currentTick.value],
    ([index, tick]) => {
        const card = cards.value[lastIndex];
        if (index === lastIndex + 1 && continuous && card && lastTick !== null) {
            const span = Math.max(1, card.endTick - card.startTick);
            const missing = Math.max(0, card.endTick - lastTick);
            if (missing < MAX_LEAD * span) {
                endLead.value = endLead.value === 0 ? missing : endLead.value * 0.7 + missing * 0.3;
            }
        }
        // Playing on, as opposed to a seek: the position moved forward by less than a beat
        const beat = bars.value[props.position.bar]?.ticksPerBeat ?? 960;
        continuous = lastTick !== null && tick >= lastTick && tick - lastTick < beat;
        lastTick = tick;
        lastIndex = index;
    },
);

// How much of the current chord has been played, 0..1: drives the fill across its card
const chordProgress = computed(() => {
    const card = cards.value[currentIndex.value];
    if (!card) {
        return 0;
    }
    const span = Math.max(1, card.endTick - card.startTick);
    const paced = Math.max(1, span - Math.min(endLead.value, MAX_LEAD * span));
    return Math.min(1, Math.max(0, (currentTick.value - card.startTick) / paced));
});

const trackMax = computed(() => (cards.value.length ? cards.value[cards.value.length - 1].x : 0));

function cardFor(card) {
    if (card.kind !== "chord") {
        return card;
    }
    const chord = { root: card.seg.region.chord.root, suffix: card.seg.region.chord.suffix, slashBass: -1 }; // the chord, not the tab's voicing
    const voicings = shellVoicings(chord, open.value, props.stringSet);
    const shells = (props.shellOrder === "fret" ? byPosition(voicings) : voicings).map((v) => ({
        ...shellProps(v),
        inversion: v.inversion,
        label: chord.suffix === "5" && v.inversion === 1 ? "5th in bass" : ["Root", "1st inv.", "2nd inv."][v.inversion],
    }));
    return { ...card, standard: standardShape(chord, open.value), shells };
}

// Only the cards near the current one are drawn
const visible = computed(() => cards.value.slice(Math.max(0, anchorIndex.value - BEHIND), Math.max(anchorIndex.value, currentIndex.value) + 1 + AHEAD).map(cardFor));

function where(card) {
    return card.startBar === card.endBar ? `Bar ${card.startBar + 1} · beat ${beatLabel(card.seg.at)}` : `Bars ${card.startBar + 1}–${card.endBar + 1}`;
}

const barsOf = (card) => Array.from({ length: card.endBar - card.startBar + 1 }, (_, k) => card.startBar + k);

// Jumping a long way (a seek, a drag of the scrollbar) should snap, not slide across the whole song
const glide = ref(true);
let lastX = 0;
watch(viewX, (x) => {
    if (Math.abs(x - lastX) > 1400) {
        glide.value = false;
        requestAnimationFrame(() => requestAnimationFrame(() => (glide.value = true)));
    }
    lastX = x;
});

// The scrollbar: a position along the strip, mapped back to a moment in the song
function tickAt(x) {
    const list = cards.value;
    let lo = 0;
    let hi = list.length - 1;
    let found = 0;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].x <= x) {
            found = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    const card = list[found];
    const progress = Math.min(1, Math.max(0, (x - card.x) / (card.width + GAP)));
    return Math.round(card.startTick + progress * (card.endTick - card.startTick));
}

// Dragging reports many positions a second; pass on the latest once per frame
let scrubFrame = 0;
function onScrub(value) {
    cancelAnimationFrame(scrubFrame);
    scrubFrame = requestAnimationFrame(() => emit("seek", tickAt(Number(value))));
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
            <div class="group" role="group" aria-label="Order of the shell shapes" title="Lowest fret puts whichever shape is nearest the nut on the left; Inversion goes root, 1st, 2nd">
                <span class="label">Order</span>
                <button :class="{ on: shellOrder === 'fret' }" @click="emit('update:shellOrder', 'fret')">Lowest fret</button>
                <button :class="{ on: shellOrder === 'inversion' }" @click="emit('update:shellOrder', 'inversion')">Inversion</button>
            </div>
            <div class="group" v-if="songTuning && !songIsStandard" role="group" aria-label="Tuning">
                <span class="label">Tuning</span>
                <button :class="{ on: tuningMode === 'standard' }" @click="emit('update:tuningMode', 'standard')">Standard</button>
                <button :class="{ on: tuningMode === 'song' }" @click="emit('update:tuningMode', 'song')">{{ songTuningName || "Song's" }}</button>
            </div>
            <span v-else class="note">Standard tuning</span>
            <!-- The tint behind each shell shape is the same wherever it appears, so the shape can be told at a glance -->
            <div class="group key" aria-label="Shape colours" title="The colour behind a shell shape says which inversion it is">
                <span class="chip inv-0">Root</span>
                <span class="chip inv-1">1st inv.</span>
                <span class="chip inv-2">2nd inv.</span>
            </div>
            <div class="group zoom" role="group" aria-label="Size">
                <span class="label">Size</span>
                <button title="Smaller" :disabled="zoom <= ZOOM_MIN" @click="setZoom(zoom - 0.25)">−</button>
                <input type="range" :min="ZOOM_MIN" :max="ZOOM_MAX" step="0.05" :value="zoom" aria-label="Zoom" @input="setZoom(Number($event.target.value))" />
                <button title="Bigger: the charts get taller than the widget and it scrolls" :disabled="zoom >= ZOOM_MAX" @click="setZoom(zoom + 0.25)">+</button>
                <button title="Back to the default size" :class="{ on: zoom === 1 }" @click="setZoom(1)">Reset</button>
            </div>
        </div>

        <p v-if="!analysis" class="note pad">Analysing the tab…</p>
        <p v-else-if="analysis.chords.length === 0" class="note pad">No chords found.</p>

        <template v-else>
            <div ref="highway" class="highway">
                <div class="strip" :class="{ glide }" :style="{ transform: `translateX(${NOW_PAD - viewX}px)` }">
                    <div
                        v-for="card in visible"
                        :key="card.key"
                        class="item"
                        :class="{ now: card.key === cards[currentIndex]?.key }"
                        :style="{ left: card.x + 'px', width: card.width + 'px' }"
                        @click="emit('seek', card.startTick)"
                    >
                        <div v-if="card.kind === 'rest'" class="rest">N.C.</div>
                        <div v-else class="card">
                            <!-- Time moving through the chord being played: a fill that grows across its card -->
                            <div v-if="card.key === cards[currentIndex]?.key" class="fill" aria-hidden="true">
                                <div class="done" :style="{ width: chordProgress * 100 + '%' }"></div>
                            </div>
                            <header>
                                <span class="name">{{ card.seg.region.name.replace(/\/.*/, "") }}</span>
                                <span class="roman">{{ card.seg.region.roman }}</span>
                                <span class="where">{{ where(card) }}</span>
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
                                        :scale="diagramScale"
                                    />
                                    <div v-else class="missing">no shape</div>
                                    <figcaption>Chart</figcaption>
                                </figure>
                                <span class="divider"></span>
                                <figure v-for="shell in card.shells" :key="shell.label" class="shell" :class="`inv-${shell.inversion}`">
                                    <ChordDiagram :frets="shell.frets" :notes="shell.notes" :base="shell.base" :scale="diagramScale" :title="`${card.seg.region.name} ${shell.label}`" />
                                    <figcaption>{{ shell.label }}</figcaption>
                                    <div class="roles">
                                        <span v-for="(r, i) in shell.roles" :key="i" :style="{ color: r.color }" :title="r.words">{{ r.label }}</span>
                                    </div>
                                </figure>
                            </div>
                            <!-- A chord held over several bars stays open: one segment per bar, the one being played lit -->
                            <div v-if="card.endBar > card.startBar" class="held" :title="`Held for ${card.endBar - card.startBar + 1} bars`">
                                <span v-for="b in barsOf(card)" :key="b" :class="{ now: b === position.bar }">{{ b + 1 }}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Scroll back and forward through the chords. This is the song position: everything else follows it. -->
            <div class="scrub">
                <span class="at">Bar {{ position.bar + 1 }} / {{ bars.length }}</span>
                <input
                    type="range"
                    min="0"
                    :max="trackMax"
                    step="1"
                    :value="scrollX"
                    aria-label="Scroll through the chords and move the song position"
                    @input="onScrub($event.target.value)"
                />
            </div>
        </template>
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
    flex-wrap: wrap;
    align-items: center;
    gap: 22px;
    margin-bottom: 6px;
    font-size: 0.8rem;

    .group {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    .zoom input {
        width: 80px;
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
    overflow-x: hidden;
    overflow-y: auto;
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
        transition: transform 0.45s ease-in-out;
    }
}

// A card sits at a fixed place on the strip; it never moves relative to its neighbours
.item {
    position: absolute;
    top: 0;
    cursor: pointer;
}

.card {
    position: relative;
    box-sizing: border-box;
    width: 100%;
    padding: 6px 8px 4px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 8px;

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

        .where {
            margin-left: auto;
            font-size: 0.7rem;
            opacity: 0.55;
        }
    }
}

.item.now .card {
    border-color: rgb(80, 160, 255);
    background: rgba(80, 160, 255, 0.1);
}

// Everything in a card sits above the fill
.card > header,
.card > .diagrams,
.card > .held {
    position: relative;
    z-index: 1;
}

.fill {
    position: absolute;
    inset: 0;
    border-radius: 7px;
    overflow: hidden;
    pointer-events: none;

    .done {
        height: 100%;
        background: linear-gradient(to right, rgba(80, 160, 255, 0.1), rgba(80, 160, 255, 0.3));
        border-right: 3px solid rgba(80, 160, 255, 0.95);
        transition: width 0.3s linear;
    }
}

// Root position, 1st and 2nd inversion each get one see-through colour, wherever the shape sits in the row
$inversions: (
    0: (80, 160, 255),
    1: (242, 170, 50),
    2: (222, 90, 170),
);

@each $n, $rgb in $inversions {
    .inv-#{$n} {
        --inv: #{nth($rgb, 1)}, #{nth($rgb, 2)}, #{nth($rgb, 3)};
    }
}

.shell {
    padding: 3px 4px 2px;
    border-radius: 8px;
    background: rgba(var(--inv), 0.17);
    box-shadow: inset 0 -3px 0 rgba(var(--inv), 0.75);

    figcaption {
        color: rgb(var(--inv));
        opacity: 1;
        font-weight: 600;
    }
}

.key {
    gap: 4px;

    .chip {
        padding: 0 8px;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 600;
        color: rgb(var(--inv));
        background: rgba(var(--inv), 0.17);
        box-shadow: inset 0 -2px 0 rgba(var(--inv), 0.75);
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
        font-size: 0.82rem;
        opacity: 0.65;
    }

    // The notes of a shell voicing, lowest string first, in their role colours
    .roles {
        display: flex;
        justify-content: center;
        gap: 10px;
        font-size: 1.1rem;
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

// A chord held for more than a bar: its bars, with the one playing lit
.held {
    display: flex;
    gap: 2px;
    margin-top: 5px;

    span {
        flex: 1;
        padding: 1px 0;
        text-align: center;
        font-size: 0.66rem;
        border-radius: 3px;
        background: rgba(128, 128, 128, 0.18);
        opacity: 0.7;

        &.now {
            background: rgba(80, 160, 255, 0.55);
            opacity: 1;
            font-weight: 700;
        }
    }
}

.rest {
    padding: 36px 0;
    text-align: center;
    border: 1px dashed rgba(128, 128, 128, 0.35);
    border-radius: 8px;
    font-size: 1.1rem;
    opacity: 0.5;
}

// The scrollbar under the strip
.scrub {
    flex: none;
    display: flex;
    align-items: center;
    gap: 12px;
    padding-top: 6px;

    .at {
        flex: none;
        min-width: 86px;
        font-size: 0.75rem;
        opacity: 0.7;
    }

    input[type="range"] {
        flex: 1;
        height: 14px;
        margin: 0;
        background: transparent;
        cursor: pointer;
        -webkit-appearance: none;
        appearance: none;

        &::-webkit-slider-runnable-track {
            height: 8px;
            border-radius: 4px;
            background: rgba(128, 128, 128, 0.28);
        }

        &::-webkit-slider-thumb {
            -webkit-appearance: none;
            width: 64px;
            height: 8px;
            border-radius: 4px;
            background: rgba(80, 160, 255, 0.9);
        }

        &::-moz-range-track {
            height: 8px;
            border-radius: 4px;
            background: rgba(128, 128, 128, 0.28);
        }

        &::-moz-range-thumb {
            width: 64px;
            height: 8px;
            border: 0;
            border-radius: 4px;
            background: rgba(80, 160, 255, 0.9);
        }
    }
}
</style>
