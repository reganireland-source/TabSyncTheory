<script setup>
import { computed } from "vue";

/**
 * One chord chart: six strings (lowest on the left, as on a printed chart) and five frets.
 * Ordinary chords show finger numbers in black dots; shell voicings show coloured, numbered dots
 * (the chord-role colours) with a small flat or sharp where a note is altered.
 */
const props = defineProps({
    // Per string, lowest first: null = not played, 0 = open, n = fret
    frets: { type: Array, required: true },
    // First fret shown; above 1, the number is written beside the chart
    base: { type: Number, default: 1 },
    // Ordinary chords: finger 1-4 per string
    fingers: { type: Array, default: null },
    barre: { type: Object, default: null },
    // Shell voicings: per string { color, label } for the dot, null for strings not in the voicing
    notes: { type: Array, default: null },
    title: { type: String, default: "" },
    // How big the chart is drawn, in screen pixels per drawing unit
    scale: { type: Number, default: 1.35 },
});

const STRINGS = 6;
const FRETS = 5;
const LEFT = 25; // room on the left for the fret number
const GAP = 11; // between strings
const TOP = 25;
const ROW = 14;
const width = LEFT + GAP * (STRINGS - 1) + 9;
const height = TOP + ROW * FRETS + 6;

const x = (string) => LEFT + string * GAP;
const rowY = (fret) => TOP + (fret - props.base + 0.5) * ROW;

const isShell = computed(() => props.notes !== null);
// In a shell voicing only three strings are in play; the rest are drawn faint
const inVoicing = (string) => (isShell.value ? props.notes[string] !== null && props.notes[string] !== undefined : true);

const dots = computed(() =>
    props.frets
        .map((fret, string) => ({ fret, string }))
        .filter((d) => d.fret !== null && d.fret > 0 && d.fret >= props.base && d.fret < props.base + FRETS)
        .map((d) => ({
            fret: d.fret,
            cx: x(d.string),
            cy: rowY(d.fret),
            finger: props.fingers ? props.fingers[d.string] : null,
            note: isShell.value ? props.notes[d.string] : null,
        }))
);

// Above the nut: ring for an open string, cross for one that isn't played
const markers = computed(() =>
    props.frets.map((fret, string) => ({ fret, string })).filter((m) => (m.fret === null && !isShell.value) || m.fret === 0)
        .map((m) => ({ cx: x(m.string), kind: m.fret === null ? "mute" : "open", note: isShell.value ? props.notes[m.string] : null }))
);

// A shell voicing is read by its two ends: the lowest and highest fret it uses, each written beside its row
const span = computed(() => {
    if (!isShell.value) {
        return null;
    }
    const frets = dots.value.map((d) => d.fret);
    return frets.length ? { lo: Math.min(...frets), hi: Math.max(...frets) } : null;
});

const barreRect = computed(() => {
    const b = props.barre;
    if (!b || b.fret < props.base || b.fret >= props.base + FRETS) {
        return null;
    }
    return { x: x(b.from) - 5, y: rowY(b.fret) - 5, w: x(b.to) - x(b.from) + 10, h: 10 };
});
</script>

<template>
    <svg class="diagram" :viewBox="`0 0 ${width} ${height}`" :width="width * scale" :height="height * scale" role="img" :aria-label="title">
        <!-- Nut (thick) at the top when the chart starts on fret 1, otherwise just a top line and the fret number -->
        <line :x1="x(0)" :x2="x(STRINGS - 1)" :y1="TOP" :y2="TOP" stroke="currentColor" :stroke-width="base === 1 ? 2.6 : 0.8" />
        <!-- Where on the neck this is: big and bold, because for a shell voicing it is the whole point -->
        <g v-if="span" fill="currentColor">
            <text :x="x(0) - 6" :y="rowY(span.lo) + 4" text-anchor="end" font-size="11.5" font-weight="800">{{ span.lo }}</text>
            <text v-if="span.hi - span.lo >= 2" :x="x(0) - 6" :y="rowY(span.lo) + 4 + 6.5" text-anchor="end" font-size="5.2" opacity="0.75">fret</text>
            <text v-if="span.hi !== span.lo" :x="x(0) - 6" :y="rowY(span.hi) + 4" text-anchor="end" font-size="11.5" font-weight="800">{{ span.hi }}</text>
        </g>
        <g v-else-if="base > 1" fill="currentColor">
            <text :x="x(0) - 6" :y="TOP + ROW * 0.62" text-anchor="end" font-size="11.5" font-weight="800">{{ base }}</text>
            <text :x="x(0) - 6" :y="TOP + ROW * 0.62 + 6.5" text-anchor="end" font-size="5.2" opacity="0.75">fret</text>
        </g>

        <!-- Frets -->
        <line v-for="f in FRETS" :key="'f' + f" :x1="x(0)" :x2="x(STRINGS - 1)" :y1="TOP + f * ROW" :y2="TOP + f * ROW" stroke="currentColor" stroke-width="0.7" opacity="0.55" />
        <!-- Strings -->
        <line
            v-for="s in STRINGS"
            :key="'s' + s"
            :x1="x(s - 1)"
            :x2="x(s - 1)"
            :y1="TOP"
            :y2="TOP + ROW * FRETS"
            stroke="currentColor"
            :stroke-width="0.9"
            :opacity="inVoicing(s - 1) ? 0.85 : 0.18"
        />

        <!-- Open and unplayed strings -->
        <template v-for="m in markers" :key="'m' + m.cx">
            <g v-if="m.kind === 'mute'" stroke="currentColor" stroke-width="1.1" opacity="0.8">
                <line :x1="m.cx - 2.8" :y1="TOP - 11.5" :x2="m.cx + 2.8" :y2="TOP - 5.8" />
                <line :x1="m.cx + 2.8" :y1="TOP - 11.5" :x2="m.cx - 2.8" :y2="TOP - 5.8" />
            </g>
            <template v-else-if="m.note">
                <circle :cx="m.cx" :cy="TOP - 8.5" r="4.8" :fill="m.note.color" />
                <text :x="m.cx" :y="TOP - 6.3" text-anchor="middle" font-size="6" font-weight="700" fill="#fff">{{ m.note.label }}</text>
            </template>
            <circle v-else :cx="m.cx" :cy="TOP - 8.5" r="3" fill="none" stroke="currentColor" stroke-width="1" opacity="0.85" />
        </template>

        <rect v-if="barreRect" :x="barreRect.x" :y="barreRect.y" :width="barreRect.w" :height="barreRect.h" rx="5" fill="#222" />

        <!-- Fretted notes -->
        <g v-for="d in dots" :key="'d' + d.cx">
            <circle :cx="d.cx" :cy="d.cy" r="5.7" :fill="d.note ? d.note.color : '#222'" />
            <text :x="d.cx" :y="d.cy + 2.4" text-anchor="middle" font-size="6.8" font-weight="700" fill="#fff">{{ d.note ? d.note.label : d.finger ?? "" }}</text>
        </g>
    </svg>
</template>

<style scoped>
.diagram {
    display: block;
    color: inherit;
}
</style>
