<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

/**
 * Shown while the recording is being measured, which takes about a minute: an overall bar, the recording's waveform
 * with the scan moving across it, and a small console of what the worker is doing, so it is plain nothing is stuck.
 * `run` is kept up to date by whoever started the work: { startedAt, stageAt, pct, to, msg, wave, log, lastNews }.
 */
const props = defineProps({ run: { type: Object, required: true } });

const now = ref(Date.now());
let timer;
onMounted(() => {
    timer = setInterval(() => (now.value = Date.now()), 200);
});
onBeforeUnmount(() => clearInterval(timer));

// Between reports the bar keeps creeping toward where the stage is heading, easing off so it never overtakes it
const shown = computed(() => {
    const { pct, to, stageAt } = props.run;
    const t = Math.max(0, (now.value - stageAt) / 1000);
    return Math.min(to, pct + (to - pct) * (1 - Math.exp(-t / 12)));
});

const elapsed = computed(() => {
    const s = Math.floor((now.value - props.run.startedAt) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
});
const quiet = computed(() => Math.floor((now.value - props.run.lastNews) / 1000));

const bars = computed(() => props.run.wave ?? []);
// The scan: bars behind it are lit; a pulse travels over the rest so the picture is never still
const scanned = computed(() => Math.floor((shown.value / 100) * bars.value.length));
const pulse = computed(() => Math.floor((now.value / 90) % Math.max(1, bars.value.length)));

const consoleEl = ref(null);
watch(
    () => props.run.log.length,
    async () => {
        await nextTick();
        if (consoleEl.value) {
            consoleEl.value.scrollTop = consoleEl.value.scrollHeight;
        }
    },
);
</script>

<template>
    <div class="analysis" role="status" aria-live="polite">
        <div class="head">
            <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
            <strong>{{ run.msg }}</strong>
            <span class="clock">{{ elapsed }}</span>
        </div>

        <div class="meter" role="progressbar" :aria-valuenow="Math.round(shown)" aria-valuemin="0" aria-valuemax="100">
            <div class="fill" :style="{ width: shown + '%' }"></div>
            <span class="label">{{ Math.round(shown) }}%</span>
        </div>

        <div class="wave" aria-hidden="true">
            <template v-if="bars.length">
                <span v-for="(h, i) in bars" :key="i" class="b" :class="{ lit: i < scanned, pulse: i === pulse }" :style="{ height: Math.max(4, h) + '%' }"></span>
            </template>
            <span v-else class="loading">Reading the recording…</span>
        </div>

        <div ref="consoleEl" class="console" aria-label="What the analysis is doing">
            <div v-for="(l, i) in run.log" :key="i" class="line"><span class="at">{{ l.at }}</span> {{ l.text }}</div>
            <div class="line live"><span class="at">{{ elapsed }}</span> {{ quiet >= 15 ? `still working, the last news was ${quiet}s ago` : "working" }}<span class="dots"></span></div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.analysis {
    border: 1px solid var(--bs-border-color, #444);
    border-radius: 8px;
    padding: 10px 12px;
    margin: 8px 0;
    background: rgba(255, 255, 255, 0.03);
}
.head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.9rem;
    .clock {
        margin-left: auto;
        font-variant-numeric: tabular-nums;
        opacity: 0.7;
    }
}
.meter {
    position: relative;
    height: 16px;
    margin: 8px 0;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.08);
    overflow: hidden;
    .fill {
        height: 100%;
        background: linear-gradient(90deg, #3a3ad8, #5a8cff);
        transition: width 0.25s linear;
    }
    .label {
        position: absolute;
        inset: 0;
        text-align: center;
        font-size: 0.7rem;
        line-height: 16px;
        font-variant-numeric: tabular-nums;
    }
}
.wave {
    display: flex;
    align-items: center;
    gap: 1px;
    height: 56px;
    .b {
        flex: 1;
        min-width: 1px;
        border-radius: 1px;
        background: rgba(255, 255, 255, 0.18);
        &.lit {
            background: #5a8cff;
        }
        &.pulse {
            background: #fff;
        }
    }
    .loading {
        margin: auto;
        font-size: 0.8rem;
        opacity: 0.6;
    }
}
.console {
    margin-top: 8px;
    height: 96px;
    overflow-y: auto;
    padding: 6px 8px;
    border-radius: 6px;
    background: #0b0d10;
    color: #9fe0a8;
    font: 0.72rem/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
    .at {
        color: #5c7a62;
        margin-right: 6px;
    }
    .live {
        color: #d8d8a0;
    }
}
.dots::after {
    content: "";
    animation: dots 1.2s steps(4, end) infinite;
}
@keyframes dots {
    0% { content: ""; }
    25% { content: "."; }
    50% { content: ".."; }
    75% { content: "..."; }
}
@media (prefers-reduced-motion: reduce) {
    .dots::after {
        animation: none;
        content: "…";
    }
}
</style>
