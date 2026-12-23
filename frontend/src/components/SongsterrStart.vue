<script setup>
import { computed, nextTick, onMounted, ref } from "vue";
import { baseURL } from "../app.js";

/**
 * For a Songsterr tab with no recording yet: Songsterr's default video for the song, fetched from YouTube and locked to
 * Songsterr's own bar times in one step. Songsterr's server will not hand its timing to this one, so the timing is added from
 * the person's own browser, once per song; the video and its title are in it, so nothing else is typed or looked up.
 */
const props = defineProps({
    tabId: { type: [String, Number], required: true },
});
const emit = defineEmits(["applied"]);

const info = ref(null);
const pasted = ref("");
const busy = ref(false);
const message = ref("");

async function load() {
    try {
        const res = await fetch(`${baseURL}/api/tab/${props.tabId}/songsterr-sources`, { credentials: "include" });
        info.value = res.ok ? await res.json() : null;
    } catch {
        info.value = null;
    }
}
onMounted(load);

// Songsterr's default video if it fits this tab's bars, else the first that does
const main = computed(() => {
    const fits = (info.value?.sources ?? []).filter((s) => s.matchesTab);
    return fits.find((s) => s.feature === null) ?? fits[0] ?? null;
});

async function post(path, body) {
    const res = await fetch(`${baseURL}/api/tab/${props.tabId}/${path}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.ok) {
        throw new Error(data.msg || "That did not work");
    }
    return data;
}

async function keep() {
    busy.value = true;
    message.value = "";
    try {
        await post("songsterr-points", { json: pasted.value.trim() });
        pasted.value = "";
        await load();
    } catch (e) {
        message.value = e.message;
    } finally {
        busy.value = false;
    }
}

// The pasted text goes into the box after the paste event's handlers, so look a moment later
function afterPaste() {
    setTimeout(keepIfComplete, 50);
}

async function keepIfComplete() {
    const text = pasted.value.trim();
    if (!text) {
        return;
    }
    try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) || parsed === null) {
            await keep();
            return;
        }
    } catch {
        // fall through to the message
    }
    message.value = "That does not read as Songsterr's list yet. Copy the whole Response (it starts with [ and ends with ]) and paste it again.";
}

async function download() {
    busy.value = true;
    message.value = "Downloading the video's audio and applying Songsterr's bar times. This takes a minute.";
    try {
        await post("songsterr-sources", { videoId: main.value.videoId });
        message.value = "";
        emit("applied");
    } catch (e) {
        message.value = e.message;
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <div v-if="info?.available" class="songsterr-start">
        <div class="label">From Songsterr</div>
        <div v-if="main" class="source">
            <div class="what">
                <div class="title">{{ main.title || main.videoId }}</div>
                <div class="meta">{{ main.author }}<template v-if="main.author"> · </template>{{ main.pointCount }} bars · Songsterr's default video</div>
            </div>
            <button class="btn btn-sm btn-primary" :disabled="busy" @click.prevent="download()">Download and sync</button>
        </div>
        <details v-else open>
            <summary>Add Songsterr timing (once per song)</summary>
            <ol class="steps">
                <li>
                    <a class="btn btn-sm btn-outline-primary" :href="info.songUrl" target="_blank" rel="noopener">Open the song on Songsterr ↗</a>
                    <span class="dim small">let it load, then open developer tools (<kbd>Cmd</kbd>+<kbd>Option</kbd>+<kbd>I</kbd>) and click Network</span>
                </li>
                <li>Type <code>video-points</code> in the filter (reload if empty), click the <code>list</code> request, open its <strong>Response</strong> tab and copy all of it.</li>
                <li>Paste it in the box below. It is kept as soon as it is pasted.</li>
            </ol>
            <textarea v-model="pasted" rows="3" class="form-control form-control-sm" placeholder="Paste here" @paste="afterPaste()"></textarea>
            <button class="btn btn-sm btn-secondary mt-1" :disabled="busy || !pasted.trim()" @click.prevent="keep()">Keep this timing</button>
        </details>
        <div v-if="message" class="small mt-1">{{ message }}</div>
    </div>
</template>

<style scoped lang="scss">
.songsterr-start {
    margin: 0 0 14px;
    padding: 8px 12px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 8px;

    .label {
        margin-bottom: 4px;
        font-size: 0.7rem;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        opacity: 0.6;
    }

    .source {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }

    .title {
        font-weight: 600;
    }

    .meta {
        font-size: 0.76rem;
        opacity: 0.65;
    }

    summary {
        cursor: pointer;
        font-size: 0.85rem;
    }

    .steps {
        margin: 8px 0;
        padding-left: 1.3rem;
        font-size: 0.85rem;

        li {
            margin-bottom: 6px;
        }

        .btn {
            margin-right: 8px;
        }
    }
}
</style>
