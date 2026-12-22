<script setup>
import { computed } from "vue";

/**
 * A small chord box for the tuning explainer: strings lowest to highest left to right, frets counted from the nut (or from
 * the capo, drawn as a bar across the top). A fret of 0 is an open string, -1 a muted one.
 */
const props = defineProps({
    frets: { type: Array, required: true },
    // A capo is drawn as a bar over the top; the frets are then counted from it
    capo: { type: Number, default: 0 },
    // Rows of frets drawn
    rows: { type: Number, default: 4 },
});

const X0 = 18;
const GAP = 15;
const TOP = 26;
const ROW = 17;
const width = X0 * 2 + GAP * 5;
const height = TOP + props.rows * ROW + 6;
const x = (string) => X0 + string * GAP;
const dots = computed(() => props.frets.map((fret, string) => ({ fret, string })).filter((d) => d.fret > 0));
</script>

<template>
    <svg :viewBox="`0 0 ${width} ${height}`" :width="width * 1.25" role="img" aria-label="Chord shape">
        <!-- nut, or the capo -->
        <rect v-if="capo" :x="X0 - 8" :y="TOP - 7" :width="GAP * 5 + 16" height="9" rx="4" class="capo" />
        <line v-else :x1="X0" :x2="X0 + GAP * 5" :y1="TOP" :y2="TOP" class="nut" />
        <text v-if="capo" :x="width - 2" :y="TOP - 12" class="capo-label">capo {{ capo }}</text>
        <line v-for="r in rows" :key="'r' + r" :x1="X0" :x2="X0 + GAP * 5" :y1="TOP + r * ROW" :y2="TOP + r * ROW" class="fret" />
        <line v-for="s in 6" :key="'s' + s" :x1="x(s - 1)" :x2="x(s - 1)" :y1="TOP" :y2="TOP + rows * ROW" class="string" />
        <template v-for="(fret, string) in frets" :key="'m' + string">
            <text v-if="fret === -1" :x="x(string)" :y="TOP - 10" class="mark">×</text>
            <circle v-else-if="fret === 0 && !capo" :cx="x(string)" :cy="TOP - 11" r="3.4" class="open" />
        </template>
        <circle v-for="d in dots" :key="'d' + d.string" :cx="x(d.string)" :cy="TOP + (d.fret - 0.5) * ROW" r="5.6" class="dot" />
    </svg>
</template>

<style scoped lang="scss">
.nut {
    stroke: currentColor;
    stroke-width: 3;
}

.capo {
    fill: #e8a33d;
}

.capo-label {
    fill: #e8a33d;
    font-size: 8px;
    font-weight: 700;
    text-anchor: end;
}

.fret,
.string {
    stroke: currentColor;
    stroke-width: 1;
    opacity: 0.45;
}

.mark {
    fill: currentColor;
    font-size: 10px;
    text-anchor: middle;
    opacity: 0.7;
}

.open {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.2;
    opacity: 0.8;
}

.dot {
    fill: #4c8dff;
}
</style>
