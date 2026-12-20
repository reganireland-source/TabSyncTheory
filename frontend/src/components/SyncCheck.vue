<script setup>
import { computed, ref } from "vue";
import { baseURL } from "../app.js";

/**
 * Sync accuracy checker for one recording: how well the saved sync sits on the audio, section by section, and a
 * refined sync to preview (judged on onsets it was not fitted on) before choosing to save it.
 */
const props = defineProps({
    tabId: { type: [String, Number], required: true },
    filename: { type: String, required: true },
});
const emit = defineEmits(["applied"]);

const busy = ref("");
const error = ref("");
const report = ref(null); // the saved sync, measured
const refined = ref(null); // a proposal, measured on held-out onsets
const showParams = ref(false);
const params = ref({ tolerance: 30, window: 2, maxshift: 800, smooth: 0.02 });

const url = (path, extra = "") => {
    const q = new URLSearchParams(Object.entries(params.value).map(([k, v]) => [k, String(v)]));
    return `${baseURL}/api/tab/${props.tabId}/audio/${encodeURIComponent(props.filename)}/${path}?${q}${extra}`;
};

async function call(kind, path, method, extra = "") {
    busy.value = kind;
    error.value = "";
    try {
        const res = await fetch(url(path, extra), { method, credentials: "include" });
        const data = await res.json();
        if (!res.ok || data.ok === false) {
            throw new Error(data.msg || data.message || `HTTP ${res.status}`);
        }
        return data;
    } catch (e) {
        error.value = e.message;
        return null;
    } finally {
        busy.value = "";
    }
}

async function check() {
    refined.value = null;
    const data = await call("check", "sync-accuracy", "GET");
    if (data) {
        report.value = data.before ?? data;
    }
}

async function preview() {
    const data = await call("refine", "sync-refine", "POST");
    if (data) {
        refined.value = data;
        report.value = data.before;
    }
}

async function apply() {
    const data = await call("apply", "sync-refine", "POST", "&apply=1");
    if (data) {
        refined.value = null;
        emit("applied");
        await check();
    }
}

// Colour for a section's typical error: green is tight, red is far out
const tone = (ms) => (ms === null ? "none" : Math.abs(ms) <= 30 ? "good" : Math.abs(ms) <= 80 ? "fair" : "poor");
const sections = computed(() => report.value?.sections ?? []);
const scale = computed(() => Math.max(100, ...sections.value.map((s) => Math.abs(s.medianMs ?? 0))));
const gain = computed(() => (refined.value ? refined.value.after.hitRate - refined.value.before.hitRate : 0));
const capped = computed(() => refined.value && refined.value.biggestNudgeMs >= refined.value.parameters.maxshift - 5);
const worthApplying = computed(() => refined.value && gain.value >= 0.05 && !capped.value);
</script>

<template>
    <div class="sync-check">
        <div class="head">
            <button class="btn btn-sm btn-outline-secondary" :disabled="busy !== ''" @click.prevent="check()">
                {{ busy === "check" ? "Checking…" : report ? "Check again" : "Check sync" }}
            </button>
            <button class="btn btn-sm btn-link" @click.prevent="showParams = !showParams">Settings</button>
            <span v-if="busy" class="text-muted small">This listens to the whole recording; it takes a few seconds.</span>
        </div>

        <div v-if="showParams" class="params">
            <label title="An onset counts as lined up when it is this close (ms)">Tolerance <input v-model.number="params.tolerance" type="number" min="5" max="100" step="5" /> ms</label>
            <label title="Bars judged together when refining">Window <input v-model.number="params.window" type="number" min="1" max="16" /> bars</label>
            <label title="Largest nudge to any bar when refining">Max shift <input v-model.number="params.maxshift" type="number" min="50" max="2000" step="50" /> ms</label>
            <label title="Higher keeps the refined path straighter, lower lets it follow the band">Smoothness <input v-model.number="params.smooth" type="number" min="0" max="1" step="0.01" /></label>
        </div>

        <div v-if="error" class="alert alert-warning py-1 mt-2 mb-0">{{ error }}</div>

        <div v-if="report" class="result">
            <ul class="verdict">
                <li v-for="(line, i) in report.verdict" :key="i">{{ line }}</li>
            </ul>
            <div class="stats">
                <span title="Share of the tab's onsets that land on an onset in the recording"><strong>{{ Math.round(report.hitRate * 100) }}%</strong> lined up (by chance {{ Math.round(report.chanceHitRate * 100) }}%)</span>
                <span title="Typical lead (+) or lag (−) of the recording against the tab, everywhere"><strong>{{ report.biasMs > 0 ? "+" : "" }}{{ report.biasMs }} ms</strong> offset</span>
                <span title="How tightly the errors cluster"><strong>{{ report.spreadMs }} ms</strong> spread</span>
                <span title="How much the typical error changes between sections of the song"><strong>{{ report.driftRangeMs }} ms</strong> drift</span>
            </div>

            <div class="strip" title="Each block is 8 bars. Height is how far off the sync is there; green is within 30 ms.">
                <div
                    v-for="s in sections"
                    :key="s.fromBar"
                    class="block"
                    :class="tone(s.medianMs)"
                    :style="{ height: 6 + (Math.abs(s.medianMs ?? 0) / scale) * 34 + 'px' }"
                    :title="`Bars ${s.fromBar + 1}–${s.toBar + 1}: ${s.medianMs === null ? 'not enough onsets' : (s.medianMs > 0 ? '+' : '') + s.medianMs + ' ms'}, ${s.hitRate === null ? '' : Math.round(s.hitRate * 100) + '% lined up'}`"
                ></div>
            </div>

            <div class="actions">
                <button class="btn btn-sm btn-outline-primary" :disabled="busy !== ''" @click.prevent="preview()">
                    {{ busy === "refine" ? "Refining…" : "Preview a refined sync" }}
                </button>
            </div>
        </div>

        <div v-if="refined" class="refined">
            <div>
                Judged on onsets it was not fitted on: lined up
                <strong>{{ Math.round(refined.before.hitRate * 100) }}% → {{ Math.round(refined.after.hitRate * 100) }}%</strong>,
                drift <strong>{{ refined.before.driftRangeMs }} → {{ refined.after.driftRangeMs }} ms</strong>,
                biggest nudge <strong>{{ refined.biggestNudgeMs }} ms</strong>.
            </div>
            <div v-if="capped" class="text-warning small">
                A nudge reached the limit, which usually means it locked onto the wrong beat. Not recommended.
            </div>
            <div v-else-if="!worthApplying" class="text-muted small">The gain is small; the current sync is about as good as this method can make it.</div>
            <button class="btn btn-sm mt-1" :class="worthApplying ? 'btn-primary' : 'btn-outline-secondary'" :disabled="busy !== ''" @click.prevent="apply()">
                {{ busy === "apply" ? "Saving…" : "Use the refined sync" }}
            </button>
            <span class="text-muted small ms-2">You can run Auto-sync again to undo it.</span>
        </div>
    </div>
</template>

<style scoped lang="scss">
.sync-check {
    margin: 8px 0 12px;
    padding: 8px 10px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 8px;
}

.head {
    display: flex;
    align-items: center;
    gap: 8px;
}

.params {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    margin-top: 6px;
    font-size: 0.82rem;

    input {
        width: 4.5em;
    }
}

.verdict {
    margin: 8px 0 4px;
    padding-left: 1.1em;
    font-size: 0.9rem;
}

.stats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 18px;
    font-size: 0.85rem;
    opacity: 0.85;
}

.strip {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 44px;
    margin: 8px 0;
    border-bottom: 1px solid rgba(128, 128, 128, 0.4);

    .block {
        flex: 1;
        min-width: 3px;
        border-radius: 2px 2px 0 0;
        background: rgba(128, 128, 128, 0.35);

        &.good {
            background: #3fb950;
        }

        &.fair {
            background: #d29922;
        }

        &.poor {
            background: #f85149;
        }
    }
}

.refined {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px dashed rgba(128, 128, 128, 0.4);
    font-size: 0.9rem;
}
</style>
