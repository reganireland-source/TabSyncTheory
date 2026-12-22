<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { segmentAtBar } from "../theory/key.ts";
import { keyName, keyUsesFlats, mod12, pcName, spellScale } from "../theory/pitch.ts";
import { DEGREE_COLORS, keyDegree, OUTSIDE_COLOR } from "../theory/roles.ts";

/**
 * The whole fretboard in the song's key: every note of the key as a dot coloured by scale degree, with the notes the
 * tab is playing right now enlarged and lit. Strings run lowest to highest from bottom to top, as on a guitar held up.
 */
const props = defineProps({
    analysis: { type: Object, default: null },
    // { bar, tick }: where playback is
    position: { type: Object, default: () => ({ bar: 0, tick: 0 }) },
    // Open strings as MIDI notes, lowest first; null for a track with no strings (a piano, say)
    tuning: { type: Array, default: null },
    // The tab's own tuning as it sounds (lowest first) and its name from the tab file ("Drop C"), for the tuning chip
    tabStrings: { type: Array, default: null },
    tuningName: { type: String, default: "" },
    // The tuning setting is "Standard", which only Chord Shapes can follow (this neck lights the tab's own frets)
    standardNote: { type: Boolean, default: false },
    // The notes sounding now: { string: 0 = lowest, fret: sounding fret counting the capo }
    playing: { type: Array, default: () => [] },
    // What each dot says: "degree" | "note" | "both"
    labels: { type: String, default: "degree" },
    // Lay the five CAGED shapes of the key over the neck
    caged: { type: Boolean, default: true },
});
const emit = defineEmits(["update:labels", "update:caged"]);

const STANDARD = [40, 45, 50, 55, 59, 64];
const FRETS = 24;
const INLAYS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
const DOUBLE_INLAYS = [12, 24];

/**
 * The CAGED system: the five open major chord shapes (C, A, G, E, D) each slide up the neck as a barre shape, and
 * together they cover the whole fretboard, in the order C A G E D, then C again. For a key, each shape is moved until
 * its root is the key's tonic; `lo`..`hi` is how many frets the shape spans from the fret its root-fret barre sits on.
 * `root` is the pitch class the open chord is built on.
 */
const CAGED = [
    { name: "C", root: 0, lo: 0, hi: 3, color: "#ff5fa2" },
    { name: "A", root: 9, lo: 0, hi: 2, color: "#f2c230" },
    { name: "G", root: 7, lo: 0, hi: 3, color: "#2ec4b6" },
    { name: "E", root: 4, lo: 0, hi: 2, color: "#a78bfa" },
    { name: "D", root: 2, lo: 0, hi: 3, color: "#ff8a3d" },
];

// Drawing units: the SVG scales to the width it is given
const NUT = 64;
const FRET_W = 50;
const ROW_H = 34;
const TOP = 26; // room above the strings for the CAGED labels
const WIDTH = NUT + FRETS * FRET_W + 14;

// Zoom: 1 fits the whole neck in the widget; more makes it bigger (the size keeps its proportions) and the widget scrolls
const ZOOM_MIN = 1;
const ZOOM_MAX = 4;
const ZOOM_KEY = "fretboard-zoom";
function savedZoom() {
    try {
        const z = Number(localStorage.getItem(ZOOM_KEY));
        return z >= ZOOM_MIN && z <= ZOOM_MAX ? z : 1;
    } catch {
        return 1;
    }
}
const zoom = ref(savedZoom());
const scroller = ref(null);
const room = ref({ w: 0, h: 0 }); // the space the widget gives the neck
let observer = null;
onMounted(() => {
    observer = new ResizeObserver(() => {
        if (scroller.value) {
            room.value = { w: scroller.value.clientWidth, h: scroller.value.clientHeight };
        }
    });
    observer.observe(scroller.value);
});
onBeforeUnmount(() => observer?.disconnect());

// Drawn size in pixels: the scale that fits the neck in the space, times the zoom
const fitScale = computed(() => (room.value.w ? Math.min(room.value.w / WIDTH, room.value.h / height.value) : 0));
const drawn = computed(() => ({ w: WIDTH * fitScale.value * zoom.value, h: height.value * fitScale.value * zoom.value }));
// The zoom that makes the neck as wide as the widget (taller than it, so it scrolls up and down)
const fillZoom = computed(() => (fitScale.value ? Math.min(ZOOM_MAX, room.value.w / WIDTH / fitScale.value) : 1));

function setZoom(value) {
    zoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
    try {
        localStorage.setItem(ZOOM_KEY, String(zoom.value));
    } catch { /* remembering the zoom is a nicety */ }
}

// Zoomed in, keep the notes being played in view
watch(() => props.playing, (notes) => {
    const el = scroller.value;
    if (!el || !notes.length || drawn.value.w <= el.clientWidth) {
        return;
    }
    const frets = notes.filter((n) => n.fret > 0).map((n) => n.fret);
    if (!frets.length) {
        return;
    }
    const x = fretX((Math.min(...frets) + Math.max(...frets)) / 2) * fitScale.value * zoom.value;
    const margin = el.clientWidth * 0.25;
    if (x < el.scrollLeft + margin || x > el.scrollLeft + el.clientWidth - margin) {
        el.scrollTo({ left: x - el.clientWidth / 2, behavior: "smooth" });
    }
});

const open = computed(() => (props.tuning?.length ? props.tuning : STANDARD));
const rows = computed(() => open.value.length);

// Not the six strings of a standard guitar: the CAGED shapes no longer fit the neck, and the strings are named on it
const customTuning = computed(() => open.value.length !== STANDARD.length || open.value.some((pitch, i) => pitch !== STANDARD[i]));
const flats = computed(() => (section.value ? keyUsesFlats(section.value.tonic, section.value.mode) : false));
// Open strings as note names, lowest first
const stringNames = computed(() => open.value.map((pitch) => pcName(mod12(pitch), flats.value)));
// The chip says what the tab file says (sounding pitches), whatever the Shapes/Concert naming of the neck below
const tabStringNames = computed(() => (props.tabStrings ?? open.value).map((pitch) => pcName(mod12(pitch), flats.value)));
const shownAsShapes = computed(() => props.tabStrings && props.tabStrings.some((pitch, i) => pitch !== open.value[i]));
const showCaged = computed(() => props.caged && !customTuning.value);
const height = computed(() => TOP + rows.value * ROW_H + 28);

const section = computed(() => (props.analysis ? segmentAtBar(props.analysis.key, props.position.bar) : null));
const names = computed(() => (section.value ? spellScale(section.value.tonic, section.value.mode) : []));

const fretX = (fret) => (fret === 0 ? NUT - 30 : NUT + (fret - 0.5) * FRET_W);
// The highest string is the top row
const rowY = (string) => TOP + (rows.value - 1 - string + 0.5) * ROW_H;

function noteAt(string, fret) {
    const pc = mod12(open.value[string] + fret);
    const k = section.value;
    const degree = k ? keyDegree(pc, k.tonic, k.mode) : null;
    return {
        pc,
        degree,
        name: degree ? names.value[degree - 1] : pcName(pc, k ? keyUsesFlats(k.tonic, k.mode) : false),
        color: degree ? DEGREE_COLORS[degree - 1] : OUTSIDE_COLOR,
    };
}

const playingKeys = computed(() => new Set(props.playing.map((p) => `${p.string}:${p.fret}`)));
const anyPlaying = computed(() => props.playing.length > 0);

// Every position of a note of the key, plus any played note that is outside it (shown grey)
const dots = computed(() => {
    if (!section.value) {
        return [];
    }
    const out = [];
    for (let string = 0; string < rows.value; string++) {
        for (let fret = 0; fret <= FRETS; fret++) {
            const note = noteAt(string, fret);
            const lit = playingKeys.value.has(`${string}:${fret}`);
            if (note.degree || lit) {
                out.push({ key: `${string}:${fret}`, x: fretX(fret), y: rowY(string), lit, ...note });
            }
        }
    }
    return out;
});

// A minor key shares its shapes with its relative major (A minor sits in the C major shapes)
const cagedRoot = computed(() => {
    const k = section.value;
    return k ? mod12(k.mode === "major" ? k.tonic : k.tonic + 3) : null;
});

// Every place each shape sits on the neck, as a band of frets. A band may start before the nut (partly visible).
const zones = computed(() => {
    if (cagedRoot.value === null) {
        return [];
    }
    const out = [];
    for (const shape of CAGED) {
        const base = mod12(cagedRoot.value - shape.root);
        for (const shift of [base - 12, base, base + 12]) {
            const from = shift + shape.lo;
            const to = shift + shape.hi;
            if (to >= 0 && from <= FRETS) {
                out.push({ key: `${shape.name}${shift}`, name: shape.name, color: shape.color, from: Math.max(0, from), to: Math.min(FRETS, to) });
            }
        }
    }
    return out;
});

// A band covers its frets in full, from the middle of the open-string column to the end of the last fret
const bandX = (zone) => (zone.from === 0 ? NUT - 30 - 17 : NUT + (zone.from - 1) * FRET_W);
const bandW = (zone) => (zone.to === 0 ? 34 : NUT + zone.to * FRET_W - bandX(zone));

const modes = [
    { value: "degree", label: "1 2 3", title: "Show the scale degree" },
    { value: "note", label: "C D E", title: "Show the note name" },
    { value: "both", label: "Both", title: "Show the degree and the note name" },
];
</script>

<template>
    <div class="fretboard">
        <div class="bar">
            <span v-if="section" class="where">{{ keyName(section.tonic, section.mode) }}</span>
            <span v-else class="where">Analysing the tab…</span>
            <span
                v-if="tuning && customTuning"
                class="tuning"
                :title="`The tab's strings as they sound, lowest to highest.${shownAsShapes ? ` The neck below names them as a guitarist plays them in the Shapes view (${stringNames.join(' ')}).` : ''} The CAGED shapes assume standard tuning.`"
            >
                {{ tuningName || "Custom tuning" }} · {{ tabStringNames.join(" ") }}
            </span>
            <span class="hint" v-if="standardNote && customTuning" title="This neck lights the notes the tab plays, at the tab's own frets, so it cannot be shown on a standard neck">Standard applies to Chord Shapes: showing Played</span>
            <span class="hint" v-if="!tuning">This track has no strings: showing a guitar in standard tuning.</span>
            <button
                class="caged"
                :class="{ on: showCaged }"
                :aria-pressed="showCaged"
                :disabled="customTuning"
                :title="customTuning ? 'The CAGED shapes only fit standard tuning' : `The five CAGED shapes (C, A, G, E, D) of ${section ? keyName(cagedRoot, 'major') : 'the key'}, which slide up the neck and join end to end`"
                @click="emit('update:caged', !caged)"
            >
                CAGED
            </button>
            <div class="zoom" role="group" aria-label="Size">
                <button title="Smaller" :disabled="zoom <= ZOOM_MIN" @click="setZoom(zoom - 0.25)">−</button>
                <input type="range" :min="ZOOM_MIN" :max="ZOOM_MAX" step="0.05" :value="zoom" aria-label="Zoom" @input="setZoom(Number($event.target.value))" />
                <button title="Bigger" :disabled="zoom >= ZOOM_MAX" @click="setZoom(zoom + 0.25)">+</button>
                <button title="Fit the whole neck in the widget" :class="{ on: zoom === 1 }" @click="setZoom(1)">Fit</button>
                <button title="As wide as the widget, scrolling up and down if needed" @click="setZoom(fillZoom)">Fill width</button>
            </div>
            <div class="modes" role="group" aria-label="What the dots say">
                <button
                    v-for="m in modes"
                    :key="m.value"
                    :class="{ on: labels === m.value }"
                    :title="m.title"
                    :aria-pressed="labels === m.value"
                    @click="emit('update:labels', m.value)"
                >
                    {{ m.label }}
                </button>
            </div>
        </div>

        <div ref="scroller" class="scroller">
        <svg :viewBox="`0 0 ${WIDTH} ${height}`" :style="{ width: drawn.w + 'px', height: drawn.h + 'px' }" role="img" aria-label="Guitar fretboard">
            <!-- wood, nut and frets -->
            <rect :x="NUT" :y="TOP" :width="FRETS * FRET_W" :height="rows * ROW_H" class="wood" rx="3" />
            <rect :x="NUT - 5" :y="TOP" width="6" :height="rows * ROW_H" class="nut" />
            <!-- CAGED: faint bands of colour, one per shape, under the strings and notes -->
            <g v-if="showCaged" class="caged-bands">
                <g v-for="z in zones" :key="z.key">
                    <rect :x="bandX(z)" :y="TOP" :width="bandW(z)" :height="rows * ROW_H" :fill="z.color" class="band" />
                    <rect :x="bandX(z)" :y="TOP - 6" :width="bandW(z)" height="4" :fill="z.color" rx="2" class="cap" />
                    <text :x="bandX(z) + bandW(z) / 2" :y="TOP - 9" :fill="z.color" class="shape-name">{{ z.name }}</text>
                </g>
            </g>
            <line v-for="f in FRETS" :key="'f' + f" :x1="NUT + f * FRET_W" :x2="NUT + f * FRET_W" :y1="TOP" :y2="TOP + rows * ROW_H" class="fret" />
            <template v-for="f in INLAYS" :key="'i' + f">
                <circle v-if="!DOUBLE_INLAYS.includes(f)" :cx="fretX(f)" :cy="TOP + (rows * ROW_H) / 2" r="5" class="inlay" />
                <template v-else>
                    <circle :cx="fretX(f)" :cy="TOP + rows * ROW_H * 0.3" r="5" class="inlay" />
                    <circle :cx="fretX(f)" :cy="TOP + rows * ROW_H * 0.7" r="5" class="inlay" />
                </template>
            </template>
            <line v-for="s in rows" :key="'s' + s" :x1="8" :x2="NUT + FRETS * FRET_W" :y1="rowY(s - 1)" :y2="rowY(s - 1)" class="string" :style="{ strokeWidth: 1 + (s <= 3 ? (4 - s) * 0.45 : 0) }" />

            <!-- the open strings, named at the nut -->
            <text v-for="(name, s) in stringNames" :key="'o' + s" :x="NUT - 54" :y="rowY(s)" class="open-name">{{ name }}</text>

            <text v-for="f in FRETS" :key="'n' + f" :x="fretX(f)" :y="TOP + rows * ROW_H + 19" class="fretno" :class="{ marked: INLAYS.includes(f) }">{{ f }}</text>

            <!-- the notes -->
            <g
                v-for="d in dots"
                :key="d.key"
                class="dot"
                :class="{ lit: d.lit, dim: anyPlaying && !d.lit, root: d.degree === 1 }"
                :style="{ transform: `translate(${d.x}px, ${d.y}px)` }"
            >
                <circle :r="d.lit ? 19 : 13" :fill="d.color" class="disc" />
                <template v-if="labels === 'both'">
                    <text y="-2.5" class="deg small">{{ d.degree ?? "" }}</text>
                    <text y="8" class="name small">{{ d.name }}</text>
                </template>
                <text v-else y="0.5" class="deg" :class="{ nm: labels === 'note' || !d.degree }">{{ labels === "note" || !d.degree ? d.name : d.degree }}</text>
            </g>
        </svg>
        </div>
    </div>
</template>

<style scoped lang="scss">
.fretboard {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 4px 10px 6px;
}

.bar {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 14px;
    margin-bottom: 2px;

    .where {
        font-weight: 600;
        font-size: 0.85rem;
    }

    .hint {
        font-size: 0.72rem;
        opacity: 0.55;
    }

    .tuning {
        padding: 0 8px;
        border: 1px solid rgba(255, 190, 60, 0.55);
        border-radius: 8px;
        background: rgba(255, 190, 60, 0.15);
        font-size: 0.72rem;
        font-weight: 600;
    }

    .caged {
        margin-left: auto;
        padding: 1px 10px;
        border: 1px solid rgba(128, 128, 128, 0.3);
        border-radius: 8px;
        background: none;
        color: inherit;
        font-size: 0.72rem;
        opacity: 0.6;
        cursor: pointer;

        &.on {
            background: rgba(255, 95, 162, 0.2);
            border-color: rgba(255, 95, 162, 0.55);
            opacity: 1;
            font-weight: 600;
        }

        &:hover:not(:disabled) {
            opacity: 1;
        }

        &:disabled {
            opacity: 0.3;
            cursor: default;
        }
    }

    .modes {
        display: flex;
        gap: 2px;
        padding: 2px;
        border: 1px solid rgba(128, 128, 128, 0.3);
        border-radius: 8px;

        button {
            padding: 1px 9px;
            border: 0;
            border-radius: 6px;
            background: none;
            color: inherit;
            font-size: 0.72rem;
            opacity: 0.6;
            cursor: pointer;

            &.on {
                background: rgba(80, 160, 255, 0.28);
                opacity: 1;
                font-weight: 600;
            }

            &:hover {
                opacity: 1;
            }
        }
    }
}

// The neck sits in the middle when it is smaller than the space, and scrolls when it is bigger
.scroller {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: auto;

    svg {
        flex: none;
        margin: auto;
    }
}

.zoom {
    display: flex;
    align-items: center;
    gap: 4px;

    input {
        width: 80px;
    }

    button {
        padding: 0 8px;
        border: 1px solid rgba(128, 128, 128, 0.35);
        border-radius: 999px;
        background: none;
        color: inherit;
        font-size: 0.72rem;
        opacity: 0.75;
        cursor: pointer;

        &:hover:not(:disabled),
        &.on {
            opacity: 1;
        }

        &:disabled {
            opacity: 0.3;
            cursor: default;
        }
    }
}

.wood {
    fill: #3a2a20;
}

.nut {
    fill: #d8cfae;
}

.fret {
    stroke: #b9bcc2;
    stroke-width: 2;
}

.string {
    stroke: #d4d6da;
    opacity: 0.85;
}

.band {
    fill-opacity: 0.16;
}

.cap {
    fill-opacity: 0.8;
}

.shape-name {
    font-size: 12px;
    font-weight: 700;
    text-anchor: middle;
}

.open-name {
    fill: currentColor;
    font-size: 12px;
    font-weight: 600;
    text-anchor: middle;
    dominant-baseline: central;
    opacity: 0.6;
}

.inlay {
    fill: #7c7468;
    opacity: 0.55;
}

.fretno {
    fill: currentColor;
    font-size: 13px;
    text-anchor: middle;
    opacity: 0.4;

    &.marked {
        opacity: 0.9;
        font-weight: 700;
    }
}

// Each dot slides to its own place, so an enlarged one grows from its centre
.dot {
    transition: opacity 0.12s;

    .disc {
        stroke: rgba(0, 0, 0, 0.35);
        stroke-width: 1.5;
        transition: r 0.12s;
    }

    &.root .disc {
        stroke: #fff;
        stroke-width: 2.5;
    }

    // The notes not being played stay clearly readable; the ones that are get size, a ring and a glow
    &.dim {
        opacity: 0.62;
    }

    &.lit {
        filter: drop-shadow(0 0 6px #fff) drop-shadow(0 0 14px rgba(255, 255, 255, 0.75));

        .disc {
            stroke: #fff;
            stroke-width: 3.5;
        }
    }

    text {
        fill: #fff;
        font-size: 14px;
        font-weight: 700;
        text-anchor: middle;
        dominant-baseline: central;
        pointer-events: none;

        &.nm {
            font-size: 12px;
        }

        &.small {
            font-size: 10.5px;
        }

        &.name {
            font-size: 9px;
            font-weight: 600;
        }
    }

    &.lit text {
        font-size: 18px;

        &.nm {
            font-size: 14px;
        }

        &.small {
            font-size: 12px;
        }

        &.name {
            font-size: 10px;
        }
    }
}
</style>
