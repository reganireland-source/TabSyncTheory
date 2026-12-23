<script setup>
import { computed } from "vue";
import { DEGREE_COLORS, OUTSIDE_COLOR } from "../theory/roles.ts";

/**
 * A slim strip of the seven note colours, one small circle each, to sit beside the tab so the colours stay in view.
 * The same colours mean the degree of the key or the role in the chord, whichever the tab is coloured by.
 */
const props = defineProps({
    // "key" or "chord"
    mode: { type: String, default: "key" },
});

const KEY = ["Tonic", "2nd", "3rd", "4th", "5th", "6th", "7th"];
const CHORD = ["Root", "9th / 2nd", "3rd", "11th / 4th", "5th", "13th / 6th", "7th"];
const labels = computed(() => (props.mode === "chord" ? CHORD : KEY));
const outside = computed(() => (props.mode === "chord" ? "Not in the chord" : "Outside the key"));
</script>

<template>
    <div class="degree-key" role="img" :aria-label="mode === 'chord' ? 'Colours: role in the chord' : 'Colours: degree in the key'">
        <span v-for="(hex, i) in DEGREE_COLORS" :key="i" class="dot" :style="{ background: hex }" :title="labels[i]">{{ i + 1 }}</span>
        <span class="dot out" :style="{ background: OUTSIDE_COLOR }" :title="outside">×</span>
    </div>
</template>

<style scoped lang="scss">
.degree-key {
    flex: none;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 5px;
    width: 22px;
    padding: 0 3px;
    opacity: 0.8;
    user-select: none;

    .dot {
        display: block;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        color: #fff;
        font-size: 10px;
        font-weight: 700;
        line-height: 16px;
        text-align: center;
        text-shadow: 0 0 2px rgba(0, 0, 0, 0.5);
    }
}
</style>
