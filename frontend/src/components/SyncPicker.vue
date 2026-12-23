<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue";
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

const savedTitle = computed(() => (savedFromSongsterr.value ? "Songsterr timing" : OPTIONS.find((o) => o.id === currentId.value)?.title ?? "Custom"));
const statusTime = computed(() => (props.status?.at ? new Date(props.status.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""));
const report = ref(null);
const analysing = ref(false);
const error = ref("");

// Songsterr's own timing for this tab, for the recordings it has timing for. Its server may refuse ours, so the person can
// paste what their own browser got (the answer of .../api/video-points/<song>/<revision>/list).
const songsterr = ref(null);
const pasted = ref("");
const songsterrBusy = ref(false);
const songsterrMsg = ref("");

async function loadSongsterr() {
    try {
        const res = await fetch(`${baseURL}/api/tab/${props.tabId}/songsterr-sources`, { credentials: "include" });
        songsterr.value = res.ok ? await res.json() : null;
    } catch {
        songsterr.value = null;
    }
    // Nothing saved yet: start on Songsterr's timing when it has some (or can be asked for it), else on the measuring
    if (!tabTouched.value && currentId.value === "none" && songsterr.value?.available) {
        tab.value = "songsterr";
    }
}

async function savePasted() {
    songsterrBusy.value = true;
    songsterrMsg.value = "";
    try {
        const res = await fetch(`${baseURL}/api/tab/${props.tabId}/songsterr-points`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ json: pasted.value.trim() }),
        });
        const data = await res.json();
        if (!data.ok) {
            throw new Error(data.msg || "That was not accepted");
        }
        pasted.value = "";
        songsterrMsg.value = `Kept timing for ${data.recordings} recording${data.recordings === 1 ? "" : "s"}.`;
        await loadSongsterr();
    } catch (e) {
        songsterrMsg.value = e.message;
    } finally {
        songsterrBusy.value = false;
    }
}

// Keep the timing as soon as it is pasted or dropped, when it reads as Songsterr's list: no button to press
// Run just after a paste lands: the text goes into the box after the paste event's handlers, so look a moment later
function afterPaste() {
    setTimeout(keepIfComplete, 50);
}

async function keepIfComplete() {
    const text = pasted.value.trim();
    if (!text) {
        return;
    }
    try {
        // A null is let through too, so the person is told why it is no use
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) || parsed === null) {
            await savePasted();
            return;
        }
    } catch {
        // fall through to the message
    }
    songsterrMsg.value = "That does not read as Songsterr's list yet. Copy the whole Response (it starts with [ and ends with ]) and paste it again.";
}

async function dropFile(event) {
    const file = event.dataTransfer?.files?.[0];
    if (file) {
        pasted.value = await file.text();
        await keepIfComplete();
    }
}

async function useSongsterr(source) {
    songsterrBusy.value = true;
    songsterrMsg.value = "";
    try {
        const res = await fetch(`${baseURL}/api/tab/${props.tabId}/audio/${encodeURIComponent(props.audio.filename)}/songsterr-exact`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ videoId: source.videoId }),
        });
        const data = await res.json();
        if (!data.ok) {
            throw new Error(data.msg || "That could not be applied");
        }
        songsterrMsg.value = `Applied Songsterr's timing: ${data.mappedPoints} bars.`;
        emit("applied");
    } catch (e) {
        songsterrMsg.value = e.message;
    } finally {
        songsterrBusy.value = false;
    }
}

const words = (text) => (text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// The recording Songsterr's default video is the one most people have: the one whose title is in this file's name
const isThisFile = (src) => !!src.title && words(props.audio.filename).includes(words(src.title));
const usable = computed(() => (songsterr.value?.sources ?? []).filter((src) => src.matchesTab));
// The one to show first: the recording named like this file, else Songsterr's default video, else the first that fits
const mainSource = computed(() => usable.value.find(isThisFile) ?? usable.value.find((src) => src.feature === null) ?? usable.value[0] ?? null);
const otherSources = computed(() => (songsterr.value?.sources ?? []).filter((src) => src !== mainSource.value));
const sourceName = (src) => src.title || src.videoId;

// A sync saved from Songsterr's bar times says so, and for which video
const songsterrVideo = computed(() => (props.audio.syncAccuracy?.source?.startsWith("songsterr:") ? props.audio.syncAccuracy.source.slice(10) : null));
const songsterrSource = computed(() => (songsterrVideo.value ? (songsterr.value?.sources ?? []).find((src) => src.videoId === songsterrVideo.value) ?? null : null));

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
onMounted(() => {
    loadStored();
    loadSongsterr();
});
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

// Three tabs, each holding its own kind of choice. Only a choice that lives on the open tab is "chosen" there.
const MANUAL_IDS = ["none", "manual-simple", "manual-advanced"];
const groupOf = (id) => (MANUAL_IDS.includes(id) ? "manual" : "auto");
const savedFromSongsterr = computed(() => !!songsterrVideo.value && currentId.value === "manual-advanced");
const savedTab = computed(() => (savedFromSongsterr.value ? "songsterr" : groupOf(currentId.value)));
const tab = ref(savedTab.value === "manual" && currentId.value === "none" ? "manual" : savedTab.value);
const tabTouched = ref(false);
function setTab(id) {
    tab.value = id;
    tabTouched.value = true;
}
const tabs = computed(() => [
    ...(songsterr.value?.available ? [{ id: "songsterr", label: "Songsterr timing" }] : []),
    { id: "manual", label: "Set it yourself" },
    { id: "auto", label: "Automated measurement" },
]);
const chosen = computed(() => {
    const id = selected.value ?? currentId.value;
    return tab.value !== "songsterr" && groupOf(id) === tab.value ? id : null;
});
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
        // Songsterr's times left as they are stay marked as Songsterr's; an edit makes them the person's own
        const unchanged = songsterrVideo.value && manualPoints.value === props.audio.advancedSync;
        emit("save", { syncMethod: "advanced", simpleSync: 0, advancedSync: manualPoints.value, ...(unchanged ? { syncAccuracy: props.audio.syncAccuracy } : {}) });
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
        <!-- What is saved now, always in view -->
        <header class="head">
            <h4>
                Sync
                <span
                    class="help"
                    title="Choose how the recording is lined up with the tab. Nothing is saved until you press the blue button on a tab. The automated methods are all scored the same way: the share of the tab's hits that line up with the recording, against the share that would by chance, and how far the error drifts between sections."
                >?</span>
            </h4>
            <div class="saved-now">
                <span class="dim">Saved sync</span>
                <strong>{{ savedTitle }}</strong>
                <span v-if="savedFromSongsterr" class="tag songsterr">from Songsterr</span>
                <span v-else-if="audio.syncAccuracy?.level" class="level" :class="audio.syncAccuracy.level">{{ levelWords[audio.syncAccuracy.level] }}</span>
            </div>
        </header>

        <!-- The result of the last save, read back from the server -->
        <div v-if="status" class="saved-status" :class="status.state" role="status">
            <template v-if="status.state === 'saving'">Saving this sync…</template>
            <template v-else-if="status.state === 'loaded'">
                <strong>✓ Saved: {{ savedTitle }}.</strong>
                {{ statusTime }}<template v-if="status.retried"> (it took a second try)</template>. The song page uses it the next time it opens.
                <button class="btn btn-sm btn-success reload" title="Open the song again from scratch, so nothing from before is kept" @click.prevent="emit('reload')">Reload song</button>
            </template>
            <template v-else>
                <strong>✗ That sync did not stay saved.</strong>
                {{ status.message || "The server returned the old one, even after trying again." }} Choose it again, and check the saved sync above.
            </template>
        </div>

        <div class="tabs" role="tablist" aria-label="Ways to sync">
            <button v-for="t in tabs" :key="t.id" type="button" role="tab" class="tab" :class="{ on: tab === t.id }" :aria-selected="tab === t.id" @click.prevent="setTab(t.id)">
                {{ t.label }}
                <span v-if="savedTab === t.id" class="dot" title="Your saved sync is on this tab"></span>
            </button>
        </div>

        <div class="panel" role="tabpanel">
            <!-- 1. Songsterr's own bar times -->
            <section v-if="tab === 'songsterr'" class="songsterr">
                <p class="lede">Songsterr's editors set the start of every bar by hand against a video. This is the most exact sync there is, when your recording is that video.</p>

                <div v-if="mainSource" class="source main">
                    <div class="what">
                        <div class="title">{{ sourceName(mainSource) }}</div>
                        <div class="meta">
                            {{ mainSource.author }}<template v-if="mainSource.author"> · </template>{{ mainSource.pointCount }} bars
                            <span v-if="isThisFile(mainSource)" class="ok">· the same video as this recording</span>
                        </div>
                    </div>
                    <button class="btn btn-primary" :disabled="songsterrBusy" title="Lock this recording to Songsterr's bar times for this video" @click.prevent="useSongsterr(mainSource)">Use these times</button>
                </div>
                <div v-else class="callout">
                    {{ songsterr.error ? "Songsterr will not give this app the bar times itself, so add them once from your browser:" : "Songsterr has no timing that fits this tab. Try Set it yourself or Automated measurement." }}
                </div>

                <details v-if="otherSources.length" class="fold">
                    <summary>{{ otherSources.length }} other recording{{ otherSources.length === 1 ? "" : "s" }} Songsterr has timing for</summary>
                    <div v-for="src in otherSources" :key="src.videoId + src.pointCount" class="source" :class="{ off: !src.matchesTab }">
                        <div class="what">
                            <div class="title">{{ sourceName(src) }}</div>
                            <div class="meta">
                                {{ src.author }}<template v-if="src.author"> · </template>{{ src.label }} · {{ src.pointCount }} bars<template v-if="!src.matchesTab"> · a different arrangement, cannot be used</template>
                            </div>
                        </div>
                        <button class="btn btn-sm btn-outline-secondary" :disabled="songsterrBusy || !src.matchesTab" @click.prevent="useSongsterr(src)">Use</button>
                    </div>
                </details>

                <details class="fold" :open="!mainSource">
                    <summary>{{ mainSource ? "Replace the stored timing" : "Add Songsterr's timing" }}</summary>
                    <div class="steps">
                        <div class="step">
                            <span class="n">1</span>
                            <div>
                                <a class="btn btn-sm btn-outline-primary" :href="songsterr.songUrl" target="_blank" rel="noopener">Open the song on Songsterr ↗</a>
                                <p>Let it load. Then open your browser's developer tools (<kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>I</kbd>) and click <strong>Network</strong>.</p>
                            </div>
                        </div>
                        <div class="step">
                            <span class="n">2</span>
                            <div>
                                <strong>Find the timing</strong>
                                <p>Type <code>video-points</code> in the filter (reload the page if the list is empty), click the <code>list</code> request, then its <strong>Response</strong> tab, and copy all of it.</p>
                            </div>
                        </div>
                        <div class="step paste">
                            <span class="n">3</span>
                            <div>
                                <strong>Paste it here</strong>
                                <textarea
                                    v-model="pasted"
                                    rows="2"
                                    class="form-control form-control-sm"
                                    placeholder="Paste here (or drop the saved file)"
                                    @paste="afterPaste()"
                                    @dragover.prevent
                                    @drop.prevent="dropFile"
                                ></textarea>
                                <button class="btn btn-sm btn-primary keep" :disabled="songsterrBusy || !pasted.trim()" @click.prevent="savePasted()">Keep this timing</button>
                            </div>
                        </div>
                    </div>
                </details>
                <div v-if="songsterrMsg" class="note" role="status">{{ songsterrMsg }}</div>
            </section>

            <!-- 2. Set it yourself -->
            <section v-else-if="tab === 'manual'">
                <p class="lede">For a backing track, or to fix a section by ear.</p>
                <div class="tiles" role="radiogroup" aria-label="Sync method">
                    <button v-for="o in manual" :key="o.id" type="button" role="radio" :aria-checked="chosen === o.id" class="tile" :class="{ picked: chosen === o.id }" @click.prevent="selected = o.id">
                        <span class="name">{{ o.title }}<span v-if="currentId === o.id" class="tag now">saved now</span><span v-if="o.id === 'manual-advanced' && savedFromSongsterr" class="tag songsterr">from Songsterr</span></span>
                        <span class="short">{{ o.id === "manual-advanced" && savedFromSongsterr ? "Songsterr's bar times" : o.short }}</span>
                    </button>
                </div>
                <div v-if="chosen === 'manual-simple'" class="editor">
                    Bar 1 starts at <input v-model.number="manualSeconds" type="number" step="0.05" class="form-control form-control-sm" /> seconds into the recording
                </div>
                <div v-if="chosen === 'manual-advanced'" class="editor">
                    <textarea v-model="manualPoints" class="form-control form-control-sm" rows="4" placeholder="\sync 0 0 600&#10;\sync 16 0 56000"></textarea>
                    <span class="dim">\sync bar occurrence milliseconds. Bar 0 is the first bar.</span>
                </div>
            </section>

            <!-- 3. Automated measurement -->
            <section v-else>
                <div class="toolbar">
                    <p class="lede">
                        The automatic methods are tried on this recording and scored the same way, so you can compare them.
                        <template v-if="report">
                            Scored on {{ report.judgedOn === "drums" ? "the tab's snare and kick hits" : "the tab's note onsets" }}, the ones each method was not fitted to.
                            <template v-if="measuredOn">Measured {{ measuredOn }}; kept until you measure again.</template>
                        </template>
                    </p>
                    <button class="btn btn-primary" :disabled="analysing" @click.prevent="analyse()">
                        {{ analysing ? "Measuring…" : report ? "Measure again" : "Measure the methods" }}
                    </button>
                </div>
                <AnalysisProgress v-if="analysing && run" :run="run" />
                <div v-if="error" class="alert alert-warning py-1 my-1">{{ error }}</div>
                <div class="tiles auto" role="radiogroup" aria-label="Automatic sync method">
                    <button v-for="o in automatic" :key="o.id" type="button" role="radio" :aria-checked="chosen === o.id" class="tile" :class="{ picked: chosen === o.id, best: candidate(o.id)?.recommended }" @click.prevent="selected = o.id">
                        <span class="name">
                            {{ o.title }}
                            <span v-if="currentId === o.id" class="tag now">saved now</span>
                            <span v-if="candidate(o.id)?.recommended" class="tag best">best</span>
                        </span>
                        <span class="short">{{ o.short }}</span>
                        <span v-if="candidate(o.id)" class="nums">
                            <span class="level" :class="candidate(o.id).metrics.level">{{ levelWords[candidate(o.id).metrics.level] }}</span>
                            {{ pct(candidate(o.id).metrics.hitRate) }} line up · {{ candidate(o.id).metrics.driftMs }} ms drift
                        </span>
                        <span v-else-if="unavailable(o)" class="nums dim">{{ missingWhy(o) }}</span>
                        <span v-else class="nums dim">not measured</span>
                    </button>
                </div>
            </section>
        </div>

        <!-- What the chosen option is, and the one button that saves it -->
        <footer v-if="tab !== 'songsterr'" class="chosen">
            <div class="about">
                <template v-if="!option">
                    <span class="dim">Choose an option above.</span>
                </template>
                <template v-else>
                    <template v-if="option.id === 'manual-advanced' && savedFromSongsterr && currentId === 'manual-advanced'">
                        <strong>Advanced, from Songsterr.</strong> Songsterr's own bar times for “{{ songsterrSource ? sourceName(songsterrSource) : songsterrVideo }}”. Edit a line to adjust a bar; an edited sync is no longer marked as Songsterr's.
                    </template>
                    <template v-else>
                        <strong>{{ option.title }}.</strong> {{ option.blurb }}
                        <span class="dim">{{ option.when }}</span>
                    </template>
                    <span v-if="chosenCandidate" class="detail">
                        Lines up {{ pct(chosenCandidate.metrics.hitRate) }} (chance {{ pct(chosenCandidate.metrics.chance) }}), drift {{ chosenCandidate.metrics.driftMs }} ms, spread {{ chosenCandidate.metrics.spreadMs }} ms<template v-if="chosenCandidate.detail?.offsetMs !== undefined">, starts at {{ (chosenCandidate.detail.offsetMs / 1000).toFixed(2) }} s</template><template v-if="chosenCandidate.detail?.scale && chosenCandidate.detail.scale !== 1">, tempo ×{{ chosenCandidate.detail.scale }}</template><template v-if="chosenCandidate.metrics.barsPastEnd">, <span class="text-warning">{{ chosenCandidate.metrics.barsPastEnd }} bars past the end</span></template>.
                    </span>
                    <span v-else-if="unavailable(option)" class="detail dim">Not available: {{ missingWhy(option) }}.</span>
                    <span v-else-if="option.kind === 'auto'" class="detail dim">Measure first: this method needs the recording analysed.</span>
                </template>
            </div>
            <button class="btn btn-primary use" :disabled="!canSave" @click.prevent="save()">Use this sync</button>
        </footer>

        <details class="fold check">
            <summary>Check the saved sync bar by bar</summary>
            <SyncCheck :tabId="tabId" :filename="audio.filename" @applied="emit('applied')" />
        </details>
    </div>
</template>

<style scoped lang="scss">
// One scale for the whole picker: spacing 4 / 8 / 12 / 16, radius 8, hairlines at a single strength
.sync-picker {
    --line: rgba(128, 128, 128, 0.28);
    --soft: rgba(128, 128, 128, 0.09);
    --accent: rgb(80, 160, 255);
    width: 100%;
    font-size: 0.875rem;
}

.dim {
    opacity: 0.6;
}

.head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 12px;

    h4 {
        margin: 0;
        font-size: 1.1rem;
    }

    .help {
        display: inline-block;
        width: 1.2em;
        height: 1.2em;
        margin-left: 6px;
        border: 1px solid var(--line);
        border-radius: 50%;
        font-size: 0.7rem;
        line-height: 1.15em;
        text-align: center;
        opacity: 0.6;
        cursor: help;
    }

    .saved-now {
        display: flex;
        align-items: center;
        gap: 8px;
    }
}

.tabs {
    display: flex;
    gap: 4px;
    border-bottom: 1px solid var(--line);

    .tab {
        position: relative;
        padding: 8px 16px;
        border: 0;
        border-bottom: 2px solid transparent;
        background: none;
        color: inherit;
        font-weight: 500;
        opacity: 0.65;
        cursor: pointer;

        &:hover {
            opacity: 1;
        }

        &.on {
            border-bottom-color: var(--accent);
            font-weight: 600;
            opacity: 1;
        }

        .dot {
            display: inline-block;
            width: 7px;
            height: 7px;
            margin-left: 6px;
            border-radius: 50%;
            background: #3fb950;
        }
    }
}

.panel {
    padding: 16px 0 8px;

    .lede {
        margin: 0 0 12px;
        max-width: 70ch;
        opacity: 0.75;
    }
}

.toolbar {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;

    .btn {
        flex: none;
    }
}

// Choices fill the width, as many across as fit
.tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;

    &.auto {
        grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    }
}

.tile {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 74px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.12s, background-color 0.12s;

    &:hover {
        background: var(--soft);
    }

    &.picked {
        border-color: var(--accent);
        background: rgba(80, 160, 255, 0.12);
    }

    &.best:not(.picked) {
        border-color: rgba(63, 185, 80, 0.6);
    }

    .name {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        font-weight: 600;
    }

    .short {
        font-size: 0.8rem;
        opacity: 0.65;
    }

    .nums {
        margin-top: auto;
        padding-top: 4px;
        font-size: 0.78rem;
    }
}

.tag {
    padding: 0 6px;
    border: 1px solid currentColor;
    border-radius: 999px;
    font-size: 0.66rem;
    font-weight: 500;
    white-space: nowrap;

    &.now {
        color: var(--accent);
    }

    &.best {
        color: #3fb950;
    }

    &.songsterr {
        color: #ff8a3d;
    }
}

.level {
    padding: 0 6px;
    border-radius: 999px;
    font-size: 0.68rem;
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

.editor {
    margin-top: 12px;

    input[type="number"] {
        display: inline-block;
        width: 7em;
    }
}

// Songsterr
.songsterr {
    .source {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 8px 0;

        &.main {
            padding: 12px 16px;
            border: 1px solid var(--line);
            border-radius: 8px;
            background: var(--soft);

            .title {
                font-size: 1rem;
            }
        }

        &.off {
            opacity: 0.45;
        }

        .what {
            min-width: 0;
        }

        .title {
            overflow: hidden;
            font-weight: 600;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .meta {
            font-size: 0.78rem;
            opacity: 0.65;
        }

        .btn {
            flex: none;
        }
    }

    .ok {
        color: #3fb97a;
    }

    .callout {
        padding: 10px 12px;
        border-left: 3px solid #d29922;
        background: rgba(210, 153, 34, 0.1);
        border-radius: 4px;
    }

    .note {
        margin-top: 8px;
    }

    // Three steps side by side
    .steps {
        display: grid;
        grid-template-columns: 1fr 1fr 1.6fr;
        gap: 12px;
        margin-top: 12px;
    }

    .step {
        display: flex;
        gap: 10px;
        padding: 12px;
        border: 1px solid var(--line);
        border-radius: 8px;

        .n {
            flex: none;
            width: 22px;
            height: 22px;
            border-radius: 50%;
            background: var(--accent);
            color: #fff;
            font-size: 0.75rem;
            font-weight: 700;
            line-height: 22px;
            text-align: center;
        }

        p {
            margin: 6px 0 0;
            font-size: 0.8rem;
            opacity: 0.7;
        }

        textarea {
            margin-top: 6px;
        }

        .keep {
            margin-top: 8px;
        }

        > div {
            flex: 1;
            min-width: 0;
        }
    }
}

.fold {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line);

    summary {
        cursor: pointer;
        opacity: 0.8;
    }

    &.check {
        margin-top: 8px;
        font-size: 0.8rem;
    }
}

.saved-status {
    margin-bottom: 12px;
    padding: 8px 12px;
    border-radius: 8px;

    &.saving {
        background: rgba(210, 153, 34, 0.15);
    }

    &.loaded {
        background: rgba(63, 185, 80, 0.15);
    }

    &.failed {
        background: rgba(248, 81, 73, 0.18);
    }

    .reload {
        margin-left: 8px;
        padding: 0 8px;
        font-size: 0.78rem;
    }
}

// The explanation on the left, the one button that saves on the right
.chosen {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line);

    .about {
        flex: 1;
        line-height: 1.4;

        .detail {
            display: block;
            margin-top: 4px;
        }
    }

    .use {
        flex: none;
        white-space: nowrap;
    }
}

@media (max-width: 720px) {
    .songsterr .steps {
        grid-template-columns: 1fr;
    }

    .head,
    .toolbar,
    .chosen {
        flex-direction: column;
        align-items: stretch;
    }
}
</style>
