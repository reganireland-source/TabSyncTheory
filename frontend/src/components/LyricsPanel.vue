<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { baseURL } from "../app.js";

const props = defineProps({
    tabId: { type: String, required: true },
    // Seconds on the recording's timeline, or null when no recording is playing.
    time: { type: Number, default: null },
});
const emit = defineEmits(["seek"]);

const lyrics = ref(null);
const status = ref("loading"); // loading | fetching | ready | error
const error = ref("");
const offset = ref(0);
const body = ref(null);
// Plain array: ref callbacks run during render, so this must not be reactive.
const lineEls = [];

async function api(path, init) {
    const res = await fetch(baseURL + `/api/tab/${props.tabId}/lyrics${path}`, { credentials: "include", ...init });
    const data = await res.json();
    if (!data.ok) {
        throw new Error(data.msg || "Request failed");
    }
    return data;
}

function setLyrics(value) {
    lyrics.value = value;
    offset.value = value?.offset ?? 0;
    status.value = "ready";
}

async function lookUp() {
    status.value = "fetching";
    try {
        setLyrics((await api("/fetch", { method: "POST" })).lyrics);
    } catch (e) {
        error.value = e.message;
        status.value = "error";
    }
}

async function load() {
    status.value = "loading";
    try {
        const { lyrics: stored } = await api("");
        if (stored) {
            setLyrics(stored);
        } else {
            await lookUp(); // first open: fetch automatically
        }
    } catch (e) {
        error.value = e.message;
        status.value = "error";
    }
}
watch(() => props.tabId, load, { immediate: true });

const lines = computed(() => lyrics.value?.lines ?? []);
const synced = computed(() => lyrics.value?.synced === true);
const tracking = computed(() => synced.value && props.time !== null);

// The last line whose start time has passed.
const activeIndex = computed(() => {
    if (!tracking.value) {
        return -1;
    }
    const now = props.time - (Number(offset.value) || 0);
    let found = -1;
    for (let i = 0; i < lines.value.length; i++) {
        const line = lines.value[i];
        if (line.text !== "" && line.t <= now) {
            found = i;
        } else if (line.t > now) {
            break;
        }
    }
    return found;
});

function lineClass(i) {
    if (!tracking.value) {
        return "";
    }
    return i === activeIndex.value ? "current" : i < activeIndex.value ? "past" : "upcoming";
}

// Keep the current line centred when the lyrics are taller than the panel.
// Backs off for a few seconds after the user scrolls by hand.
let manualUntil = 0;
function onManualScroll() {
    manualUntil = Date.now() + 4000;
}
watch(activeIndex, async (i) => {
    await nextTick();
    const el = lineEls[i];
    const box = body.value;
    if (!el || !box || Date.now() < manualUntil || box.scrollHeight <= box.clientHeight) {
        return;
    }
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: "smooth" });
});

function seek(line) {
    if (tracking.value && line.t !== null) {
        emit("seek", Math.max(0, line.t + (Number(offset.value) || 0)));
    }
}

let saveTimer = 0;
function onOffsetInput() {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
        api("/offset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ offset: Number(offset.value) || 0 }),
        }).catch((e) => console.error("[lyrics] saving offset failed:", e));
    }, 400);
}
onBeforeUnmount(() => window.clearTimeout(saveTimer));
</script>

<template>
    <div class="lyrics">
        <button v-if="status === 'ready' || status === 'error'" class="refetch" title="Look the lyrics up again" @click="lookUp()">↻ Refresh</button>

        <p v-if="status === 'loading' || status === 'fetching'" class="note">Looking for lyrics…</p>
        <p v-else-if="status === 'error'" class="note">Couldn't fetch lyrics: {{ error }}</p>
        <p v-else-if="lines.length === 0" class="note">No lyrics found for “{{ lyrics.query }}”.</p>

        <template v-else>
            <p v-if="!synced" class="note">Unsynced lyrics: there's no timing to follow.</p>
            <p v-else-if="time === null" class="note">Choose an audio recording to follow along.</p>

            <div ref="body" class="body" @wheel.passive="onManualScroll" @touchmove.passive="onManualScroll">
                <template v-for="(line, i) in lines" :key="i">
                    <div v-if="line.text === ''" class="gap"></div>
                    <div
                        v-else
                        :ref="(el) => (lineEls[i] = el)"
                        class="line"
                        :class="[lineClass(i), { seekable: tracking }]"
                        @click="seek(line)"
                    >
                        {{ line.text }}
                    </div>
                </template>
            </div>

            <label v-if="synced" class="offset" title="Shift lyric timing if it runs early or late">
                Offset
                <input type="number" step="0.1" v-model.number="offset" @input="onOffsetInput" />
                s
            </label>
        </template>
    </div>
</template>

<style scoped lang="scss">
.lyrics {
    // Fills the widget; the widget frame provides the border and title.
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 10px 14px;
}

.refetch {
    align-self: flex-end;
    background: none;
    border: 0;
    color: inherit;
    font-size: 0.8rem;
    opacity: 0.6;
    cursor: pointer;

    &:hover {
        opacity: 1;
    }
}

.note {
    margin: 0 0 8px;
    font-size: 0.85rem;
    opacity: 0.6;
}

.body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    position: relative; // so line.offsetTop is measured from the scroll box
}

.line {
    padding: 2px 6px;
    margin: 1px 0;
    border-radius: 4px;
    line-height: 1.4;
    transition: opacity 0.2s, background-color 0.2s;

    &.past {
        opacity: 0.4;
    }

    &.upcoming {
        opacity: 0.85;
    }

    &.current {
        opacity: 1;
        font-weight: 600;
        background-color: rgba(80, 160, 255, 0.25);
    }

    &.seekable {
        cursor: pointer;

        &:hover {
            background-color: rgba(128, 128, 128, 0.2);
        }
    }
}

.gap {
    height: 14px;
}

.offset {
    margin-top: 10px;
    font-size: 0.85rem;
    opacity: 0.8;

    input {
        width: 70px;
        margin: 0 4px;
    }
}
</style>
