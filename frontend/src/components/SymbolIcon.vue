<script setup>
import { computed } from "vue";
import { DEGREE_COLORS } from "../theory/roles.ts";

/**
 * Minimal line symbols for the widget bar: one stroke weight, rounded ends, a single accent colour each (the
 * Colors one carries three). The shapes are fixed strings below, never user input.
 */
const props = defineProps({
    name: { type: String, required: true },
    size: { type: Number, default: 30 },
});

const GOLD = "#f4c430";
const symbols = {
    chords: {
        color: DEGREE_COLORS[0],
        // a chord diagram: strings, two frets, two fingered notes
        svg: `<path d="M7 4v16M12 4v16M17 4v16M5 9h14M5 15h14"/><circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none"/><circle cx="17" cy="18" r="1.9" fill="currentColor" stroke="none"/>`,
    },
    key: {
        color: GOLD,
        svg: `<circle cx="8" cy="12" r="3.6"/><path d="M11.6 12H21M18 12v3M21 12v2.5"/>`,
    },
    legend: {
        color: null,
        // three colour dots
        svg: `<circle cx="6.5" cy="12" r="3.2" fill="${DEGREE_COLORS[0]}" stroke="none"/><circle cx="12" cy="12" r="3.2" fill="${DEGREE_COLORS[3]}" stroke="none"/><circle cx="17.5" cy="12" r="3.2" fill="${DEGREE_COLORS[5]}" stroke="none"/>`,
    },
    nextLyric: {
        color: DEGREE_COLORS[4],
        svg: `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/>`,
    },
    shapes: {
        color: DEGREE_COLORS[3],
        // a fretboard on its side with three notes
        svg: `<rect x="3" y="6.5" width="18" height="11" rx="1.5"/><path d="M9 6.5v11M15 6.5v11"/><circle cx="6" cy="10" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="14" r="1.3" fill="currentColor" stroke="none"/><circle cx="18" cy="10" r="1.3" fill="currentColor" stroke="none"/>`,
    },
    tab: {
        color: DEGREE_COLORS[1],
        svg: `<path d="M3 7h18M3 12h18M3 17h18"/><circle cx="8" cy="12" r="2.2" fill="currentColor" stroke="none"/><circle cx="15" cy="7" r="2.2" fill="currentColor" stroke="none"/>`,
    },
    lyrics: {
        color: DEGREE_COLORS[6],
        svg: `<path d="M4 7h16M4 12h10M4 17h14"/>`,
    },
    learn: {
        color: DEGREE_COLORS[5],
        svg: `<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14"/>`,
    },
    chordNames: {
        color: DEGREE_COLORS[0],
        // a chord name written above a staff
        svg: `<path d="M6.5 11L10 3.5 13.5 11M7.8 8.6h4.4"/><path d="M3 15h18M3 19h18"/>`,
    },
    noteNames: {
        color: DEGREE_COLORS[4],
        // a note head and stem, with its letter underneath
        svg: `<ellipse cx="9" cy="15" rx="3.2" ry="2.4" fill="currentColor" stroke="none"/><path d="M12 15V4l5 2.5"/><path d="M14.5 21h5"/>`,
    },
    fretboard: {
        color: DEGREE_COLORS[2],
        svg: `<path d="M3 8h18M3 12h18M3 16h18M9 5v14M15 5v14"/><circle cx="12" cy="8" r="1.9" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.9" fill="currentColor" stroke="none"/><circle cx="6" cy="16" r="1.9" fill="currentColor" stroke="none"/>`,
    },
    parts: {
        color: DEGREE_COLORS[1],
        // two staves, with an arrow passing from one to the other
        svg: `<path d="M3 6h12M3 10h12M3 14h12M9 18h12"/><path d="M15 6l5 4-5 4"/>`,
    },
    perform: {
        color: GOLD,
        svg: `<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>`,
    },
};

const symbol = computed(() => symbols[props.name] ?? { color: null, svg: "" });
</script>

<template>
    <svg
        class="symbol"
        viewBox="0 0 24 24"
        :width="size"
        :height="size"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
        :style="symbol.color ? { color: symbol.color } : null"
        aria-hidden="true"
        v-html="symbol.svg"
    ></svg>
</template>
