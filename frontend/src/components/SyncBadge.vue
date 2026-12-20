<script setup>
import { computed } from "vue";

/**
 * How accurate the audio sync is, when the auto-sync engine measured it. Shows nothing for a sync that was set by hand
 * (or made before accuracy was recorded): there is no number to report, and none is made up.
 */
const props = defineProps({
    // { level: "good" | "fair" | "poor", z: number } or undefined
    accuracy: { type: Object, default: null },
});

const labels = { good: "good", fair: "fair", poor: "low" };

const hint = computed(() => {
    const a = props.accuracy;
    if (!a) {
        return "";
    }
    if (a.hitRate !== undefined) {
        const how = { none: "no sync", "engine-simple": "one shift", "engine-advanced": "shift and tempo", warp: "following the music", drums: "following the drums" }[a.method] ?? a.method;
        const what = a.basis === "drums" ? "snare and kick hits" : "notes";
        return `Measured for "${how}": ${Math.round(a.hitRate * 100)}% of the tab's ${what} line up with the recording (${Math.round(a.chance * 100)}% would by chance), and the error drifts ${a.driftMs} ms between sections. That is ${a.z.toFixed(1)} standard deviations better than chance. Trust your ears over it.`;
    }
    const base = `Auto-sync measured the tab's notes lining up with the audio ${a.z.toFixed(1)} standard deviations better than chance (good is 3.5 or more, fair 2 or more).`;
    return a.level === "poor"
        ? `${base} That is low: check the sync by ear, or adjust it by hand.`
        : `${base} It is a statistical score, not a guarantee, so trust your ears over it.`;
});
</script>

<template>
    <span v-if="accuracy" class="sync-badge" :class="accuracy.level" :title="hint">
        <span class="dot"></span>Sync {{ labels[accuracy.level] }}
    </span>
</template>

<style scoped lang="scss">
.sync-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 1px 8px;
    border: 1px solid currentColor;
    border-radius: 999px;
    font-size: 0.75rem;
    white-space: nowrap;

    .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
    }

    &.good {
        color: #23b457;
    }

    &.fair {
        color: #de8f15;
    }

    &.poor {
        color: #db4040;
    }
}
</style>
