<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { baseURL } from "../app.js";
import SyncCheck from "./SyncCheck.vue";
import AnalysisProgress from "./AnalysisProgress.vue";

/**
 * Every way to line the tab up with one recording, described and selectable. Nothing is saved until "Use this sync".
 * The automatic ones are measured the same way on this recording, so their numbers can be compared before choosing.
 */
const props = defineProps({
    tabId: { type: [String, Number], required: true },
    // { filename, syncMethod, simpleSync (ms), advancedSync (text), syncAccuracy }
    audio: { type: Object, required: true },
    // How the last save went: { state: "saving" | "loaded" | "failed", at, retried, message }, or null
    status: { type: Object, default: null },
});
const emit = defineEmits(["save", "applied", "reload"]);

const OPTIONS = [
    {
        id: "none",
        title: "No sync",
        short: "Plays as written",
        kind: "fixed",
        blurb: "Nothing is done. The recording starts when the tab starts, and the tab keeps its own tempo.",
        when: "Right for a backing track made from this tab, or for a first listen.",
    },
    {
        id: "manual-simple",
        title: "Simple",
        short: "You set one start time",
        kind: "manual",
        blurb: "One time shift for the whole song: where in the recording does bar 1 start?",
        when: "Good when the band plays to a click and the tab's tempo is right. You type the number.",
    },
    {
        id: "manual-advanced",
        title: "Advanced",
        short: "Times for chosen bars",
        kind: "manual",
        blurb: "A start time for the bars you choose, written as \\sync lines; the bars between are spread evenly.",
        when: "For fixing one section by ear, or pasting points from another tool.",
    },
    {
        id: "engine-simple",
        title: "One shift",
        short: "One time shift",
        kind: "auto",
        blurb: "The original auto-sync, offset only. It finds the single best time shift by lining up the tab's drum hits with the recording's.",
        when: "Fast, and fine for a steady band with clear drums. It cannot follow a tempo that moves.",
    },
    {
        id: "engine-advanced",
        title: "Shift and tempo",
        short: "Shift plus tempo",
        kind: "auto",
        blurb: "The original auto-sync, advanced mode: a shift, a tempo correction of up to 3%, and a small correction for each stretch of bars.",
        when: "For recordings a little faster or slower than the tab. It still works from drum hits, so it struggles with sparse songs.",
    },
    {
        id: "drums",
        title: "Follow the drums",
        short: "Snare and kick, bar by bar",
        kind: "auto",
        needs: "a drum track in the tab",
        blurb: "New. It finds the snare and the kick in the recording and lines up the tab's snare and kick hits with them, bar by bar. The notes of the other instruments settle which bar is which.",
        when: "Best for a band with a steady drum kit, rock especially. It does not need the recording to keep perfect time. Judged on the drum hits alone, which is a much stricter test.",
    },
    {
        id: "warp",
        title: "Follow the music",
        short: "Follows tempo drift",
        kind: "auto",
        blurb: "New. It matches the tab to the recording by the notes that are sounding, bends the match to follow a free-time intro or a band that speeds up and slows down, then tightens every bar against the recording's attacks.",
        when: "Best for ballads and live recordings. It is slower (about a minute) and is checked against the same measure as the others.",
    },
];

const selected = ref(null);
const manualSeconds = ref((props.audio.simpleSync || 0) / 1000);
const manualPoints = ref(props.audio.advancedSync || "");

// What is saved on the server, as one value: when it changes (a save, an automatic one, another window) the picker
// follows it, so the tiles and the manual boxes always show the saved truth and not what they were when the page opened
const savedSignature = computed(() => [props.audio.syncMethod, props.audio.simpleSync, props.audio.advancedSync, props.audio.syncAccuracy?.method].join("|"));
watch(savedSignature, () => {
    selected.value = null;
    manualSeconds.value = (props.audio.simpleSync || 0) / 1000;
    manualPoints.value = props.audio.advancedSync || "";
});

const savedTitle = computed(() => OPTIONS.find((o) => o.id === currentId.value)?.title ?? "Custom");
const statusTime = computed(() => (props.status?.at ? new Date(props.status.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""));
const report = ref(null);
const analysing = ref(false);
const error = ref("");

// The results of the last measuring are kept on the server: show them again without running it
async function loadStored() {
    const filename = props.audio.filename;
    try {
        const res = await fetch(`${baseURL}/api/tab/${props.tabId}/audio/${encodeURIComponent(filename)}/sync-candidates`, { credentials: "include" });
        const data = res.ok ? await res.json() : null;
        // Not if the person has moved on to another recording, or has measured again meanwhile
        if (data?.report && props.audio.filename === filename && !report.value) {
            report.value = data.report;
        }
    } catch {
        // nothing stored, or the server did not answer: the picker just shows "not measured"
    }
}
onMounted(loadStored);
watch(() => props.audio.filename, () => {
    report.value = null;
    loadStored();
});
const measuredOn = computed(() => (report.value?.measuredAt ? new Date(report.value.measuredAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""));

const candidate = (id) => report.value?.candidates.find((c) => c.id === id) ?? null;

// Which option the saved sync is, as far as it can be told
const currentId = computed(() => {
    const a = props.audio;
    if (a.syncAccuracy?.method && OPTIONS.some((o) => o.id === a.syncAccuracy.method)) {
        return a.syncAccuracy.method;
    }
    if (a.syncMethod === "advanced") {
        return "manual-advanced";
    }
    return a.simpleSync === 0 ? "none" : "manual-simple";
});

const chosen = computed(() => selected.value ?? currentId.value);
const option = computed(() => OPTIONS.find((o) => o.id === chosen.value));
const chosenCandidate = computed(() => candidate(chosen.value));

const canSave = computed(() => {
    const o = option.value;
    if (!o) {
        return false;
    }
    if (o.kind === "auto") {
        return !!chosenCandidate.value;
    }
    if (o.id === "manual-advanced") {
        return manualPoints.value.trim().length > 0;
    }
    return o.id === "manual-simple" ? Number.isFinite(Number(manualSeconds.value)) : true;
});

// What the measuring is up to, shown while it runs (see AnalysisProgress)
const run = ref(null);

function clock(startedAt) {
    const sec = Math.floor((Date.now() - startedAt) / 1000);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

function heard(p) {
    const r = run.value;
    r.lastNews = Date.now();
    if (p.wave) {
        r.wave = p.wave;
    }
    if (p.type === "stage") {
        r.pct = p.pct;
        r.to = p.to;
        r.stageAt = Date.now();
        r.msg = p.msg;
        r.log.push({ at: clock(r.startedAt), text: p.msg });
    }
}

async function analyse() {
    analysing.value = true;
    error.value = "";
    const started = Date.now();
    run.value = { startedAt: started, stageAt: started, pct: 0, to: 3, msg: "Starting", wave: null, log: [], lastNews: started };
    try {
        const res = await fetch(`${baseURL}/api/tab/${props.tabId}/audio/${encodeURIComponent(props.audio.filename)}/sync-candidates?stream=1`, { method: "POST", credentials: "include" });
        if (!res.ok || !res.body) {
            throw new Error((await res.json().catch(() => ({}))).msg || `HTTP ${res.status}`);
        }
        // One JSON object per line: progress while it runs, then {done} or {error}
        let data = null;
        const lines = (async function* () {
            let pending = "";
            for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
                pending += chunk;
                const parts = pending.split("\n");
                pending = parts.pop();
                yield* parts.filter(Boolean);
            }
            if (pending.trim()) {
                yield pending;
            }
        })();
        for await (const line of lines) {
            const msg = JSON.parse(line);
            if (msg.progress) {
                heard(msg.progress);
            } else if (msg.error) {
                throw new Error(msg.error);
            } else if (msg.done) {
                data = msg.done;
            }
        }
        if (!data) {
            throw new Error("The measuring stopped before it finished. Try again.");
        }
        report.value = data;
        const best = data.candidates.find((c) => c.recommended);
        if (best && selected.value === null) {
            selected.value = best.id;
        }
    } catch (e) {
        error.value = e.message;
    } finally {
        analysing.value = false;
        run.value = null;
    }
}

function save() {
    const o = option.value;
    const c = chosenCandidate.value;
    const accuracy = c ? { level: c.metrics.level, z: c.z, method: c.id, hitRate: c.metrics.hitRate, chance: c.metrics.chance, driftMs: c.metrics.driftMs, basis: report.value?.judgedOn } : undefined;
    if (o.kind === "auto") {
        emit("save", { syncMethod: c.syncMethod, simpleSync: c.simpleSync, advancedSync: c.advancedSync, syncAccuracy: accuracy });
    } else if (o.id === "none") {
        emit("save", { syncMethod: "simple", simpleSync: 0, advancedSync: "", syncAccuracy: accuracy });
    } else if (o.id === "manual-simple") {
        emit("save", { syncMethod: "simple", simpleSync: Math.round(Number(manualSeconds.value) * 1000), advancedSync: "" });
    } else {
        emit("save", { syncMethod: "advanced", simpleSync: 0, advancedSync: manualPoints.value });
    }
}

const pct = (x) => `${Math.round(x * 100)}%`;
const levelWords = { good: "Good", fair: "Fair", poor: "Low" };
const manual = OPTIONS.filter((o) => o.kind !== "auto");
const automatic = OPTIONS.filter((o) => o.kind === "auto");
// A measured method that came back with nothing: the tab does not have what it needs
const unavailable = (o) => !!report.value && !!o.needs && !candidate(o.id);
// Why a measured method has no numbers: the tab lacks what it needs, or the drums could not be heard in the mix
const missingWhy = (o) => {
    const skipped = report.value?.drumsSkipped;
    if (o.id === "drums" && skipped) {
        return `drums too faint in this mix (${pct(skipped.hitRate)} vs ${pct(skipped.chance)} by chance)`;
    }
    return `needs ${o.needs}`;
};
</script>

<template>
    <div class="sync-picker">
        <div class="top">
            <h4>
                Sync
                <span
                    class="help"
                    title="Each automatic method can be measured on this recording. They are all scored on the same notes: the share that line up with the recording against the share that would by chance, and how far the error drifts between sections. Nothing is saved until you press Use this sync."
                >?</span>
            </h4>
            <button class="btn btn-sm btn-primary" :disabled="analysing" @click.prevent="analyse()">
                {{ analysing ? "Measuring…" : report ? "Measure again" : "Measure the automatic methods" }}
            </button>
        </div>
        <AnalysisProgress v-if="analysing && run" :run="run" />
        <div v-if="error" class="alert alert-warning py-1 my-1">{{ error }}</div>

        <!-- The result of the last save, read back from the server -->
        <div v-if="status" class="saved-status" :class="status.state" role="status">
            <template v-if="status.state === 'saving'">Saving this sync…</template>
            <template v-else-if="status.state === 'loaded'">
                <strong>✓ Sync approach loaded: {{ savedTitle }}.</strong>
                Saved at {{ statusTime }}<template v-if="status.retried"> (it took a second try)</template>. The song page uses it the next time it opens.
                <button class="btn btn-sm btn-success reload" title="Open the song again from scratch, so nothing from before is kept" @click.prevent="emit('reload')">Reload song</button>
            </template>
            <template v-else>
                <strong>✗ That sync did not stay saved.</strong>
                {{ status.message || "The server returned the old one, even after trying again." }} Choose it again, and check the saved tile below.
            </template>
        </div>

        <div class="group-label">Set it yourself</div>
        <div class="tiles" role="radiogroup" aria-label="Sync method">
            <button v-for="o in manual" :key="o.id" type="button" role="radio" :aria-checked="chosen === o.id" class="tile" :class="{ picked: chosen === o.id }" @click.prevent="selected = o.id">
                <span class="name">{{ o.title }}<span v-if="currentId === o.id" class="tag now">saved now</span></span>
                <span class="short">{{ o.short }}</span>
                <span v-if="candidate(o.id)" class="nums"><span class="level" :class="candidate(o.id).metrics.level">{{ levelWords[candidate(o.id).metrics.level] }}</span> {{ pct(candidate(o.id).metrics.hitRate) }} line up · {{ candidate(o.id).metrics.driftMs }} ms drift</span>
            </button>
        </div>

        <div class="group-label">Measured for you</div>
        <div class="tiles" role="radiogroup" aria-label="Automatic sync method">
            <button v-for="o in automatic" :key="o.id" type="button" role="radio" :aria-checked="chosen === o.id" class="tile" :class="{ picked: chosen === o.id, best: candidate(o.id)?.recommended }" @click.prevent="selected = o.id">
                <span class="name">
                    {{ o.title }}
                    <span v-if="currentId === o.id" class="tag now">saved now</span>
                    <span v-if="candidate(o.id)?.recommended" class="tag best">best</span>
                </span>
                <span class="short">{{ o.short }}</span>
                <span v-if="candidate(o.id)" class="nums"><span class="level" :class="candidate(o.id).metrics.level">{{ levelWords[candidate(o.id).metrics.level] }}</span> {{ pct(candidate(o.id).metrics.hitRate) }} line up · {{ candidate(o.id).metrics.driftMs }} ms drift</span>
                <span v-else-if="unavailable(o)" class="nums dim">{{ missingWhy(o) }}</span>
                <span v-else class="nums dim">not measured</span>
            </button>
        </div>

        <div v-if="report" class="basis dim">
            Every method is scored on {{ report.judgedOn === "drums" ? "the tab's snare and kick hits, the ones it was not fitted to" : "the tab's onsets it was not fitted to" }}.
            <template v-if="measuredOn">Measured {{ measuredOn }}; the scores are kept until you measure again.</template>
        </div>

        <div class="chosen">
            <div class="about">
                <strong>{{ option?.title }}.</strong> {{ option?.blurb }}
                <span class="dim">{{ option?.when }}</span>
                <span v-if="chosenCandidate" class="detail">
                    Lines up {{ pct(chosenCandidate.metrics.hitRate) }} (chance {{ pct(chosenCandidate.metrics.chance) }}), drift {{ chosenCandidate.metrics.driftMs }} ms, spread {{ chosenCandidate.metrics.spreadMs }} ms<template v-if="chosenCandidate.detail?.offsetMs !== undefined">, starts at {{ (chosenCandidate.detail.offsetMs / 1000).toFixed(2) }} s</template><template v-if="chosenCandidate.detail?.scale && chosenCandidate.detail.scale !== 1">, tempo ×{{ chosenCandidate.detail.scale }}</template><template v-if="chosenCandidate.metrics.barsPastEnd">, <span class="text-warning">{{ chosenCandidate.metrics.barsPastEnd }} bars past the end</span></template>.
                </span>
                <span v-else-if="unavailable(option)" class="detail dim">Not available: {{ missingWhy(option) }}.</span>
                <span v-else-if="option?.kind === 'auto'" class="detail dim">Measure first: this method needs the recording analysed.</span>
            </div>
            <button class="btn btn-primary use" :disabled="!canSave" @click.prevent="save()">Use this sync</button>
        </div>

        <div v-if="chosen === 'manual-simple'" class="manual">
            Bar 1 starts at <input v-model.number="manualSeconds" type="number" step="0.05" class="form-control form-control-sm" /> seconds into the recording
        </div>
        <div v-if="chosen === 'manual-advanced'" class="manual">
            <textarea v-model="manualPoints" class="form-control form-control-sm" rows="4" placeholder="\sync 0 0 600&#10;\sync 16 0 56000"></textarea>
            <span class="dim">\sync bar occurrence milliseconds. Bar 0 is the first bar.</span>
        </div>

        <details class="more">
            <summary>Check the saved sync bar by bar</summary>
            <SyncCheck :tabId="tabId" :filename="audio.filename" @applied="emit('applied')" />
        </details>
    </div>
</template>

<style scoped lang="scss">
.sync-picker {
    margin: 8px 0 10px;
    padding: 10px 12px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 12px;
    background: rgba(128, 128, 128, 0.05);
}

.top {
    display: flex;
    align-items: center;
    gap: 10px;

    h4 {
        margin: 0;
        font-size: 1rem;
        flex: none;
    }

    .busy {
        flex: 1;
        font-size: 0.78rem;
        color: #d29922;
    }

    .btn {
        margin-left: auto;
        flex: none;
    }
}

.help {
    display: inline-block;
    width: 1.2em;
    height: 1.2em;
    margin-left: 4px;
    border: 1px solid rgba(128, 128, 128, 0.6);
    border-radius: 50%;
    font-size: 0.72rem;
    line-height: 1.1em;
    text-align: center;
    opacity: 0.7;
    cursor: help;
}

.group-label {
    margin: 8px 0 3px;
    font-size: 0.66rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.55;
}

.tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;

    @media (max-width: 640px) {
        grid-template-columns: 1fr;
    }
}

.tile {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 6px 9px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 9px;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.12s, background-color 0.12s;

    &:hover {
        background: rgba(128, 128, 128, 0.1);
    }

    &.picked {
        border-color: rgb(80, 160, 255);
        background: rgba(80, 160, 255, 0.14);
    }

    &.best:not(.picked) {
        border-color: rgba(63, 185, 80, 0.6);
    }

    .name {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 600;
        font-size: 0.88rem;
    }

    .short {
        font-size: 0.75rem;
        opacity: 0.65;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .nums {
        margin-top: 2px;
        font-size: 0.72rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
}

.tag {
    padding: 0 6px;
    border: 1px solid currentColor;
    border-radius: 999px;
    font-size: 0.62rem;
    font-weight: 500;

    &.now {
        color: rgb(80, 160, 255);
    }

    &.best {
        color: #3fb950;
    }
}

.level {
    padding: 0 6px;
    border-radius: 999px;
    font-size: 0.66rem;
    font-weight: 700;
    color: #111;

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

.saved-status .reload {
    margin-left: 6px;
    padding: 0 8px;
    font-size: 0.78rem;
}

.saved-status {
    margin: 6px 0 2px;
    padding: 5px 9px;
    border-radius: 8px;
    font-size: 0.82rem;

    &.saving {
        background: rgba(210, 153, 34, 0.15);
    }

    &.loaded {
        background: rgba(63, 185, 80, 0.15);
    }

    &.failed {
        background: rgba(248, 81, 73, 0.18);
    }
}

.basis {
    margin-top: 6px;
    font-size: 0.72rem;
}

.chosen {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid rgba(128, 128, 128, 0.25);

    .about {
        flex: 1;
        font-size: 0.82rem;
        line-height: 1.35;

        .detail {
            display: block;
            margin-top: 2px;
        }
    }

    .use {
        flex: none;
        white-space: nowrap;
    }
}

.manual {
    margin-top: 6px;
    font-size: 0.84rem;

    input[type="number"] {
        display: inline-block;
        width: 6.5em;
    }
}

.more {
    margin-top: 8px;
    font-size: 0.8rem;

    summary {
        cursor: pointer;
        opacity: 0.7;
    }
}

.dim {
    opacity: 0.6;
}
</style>
