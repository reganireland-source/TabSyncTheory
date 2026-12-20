<script setup>
import { computed, watch } from "vue";
import { loadLyrics, lyricsEntry } from "../lyrics-store.js";

/**
 * A performance view of the lyrics: the line being sung, big, and the ones after it, only slightly smaller.
 * Meant to be read from a distance while playing. How many lines are shown (1 to 4) is set by the stepper in the corner.
 */
const props = defineProps({
    tabId: { type: String, required: true },
    // Seconds on the recording's timeline, or null when no recording is playing.
    time: { type: Number, default: null },
    // How many lines to show: the one being sung and the lines after it
    lines: { type: Number, default: 2 },
});
const emit = defineEmits(["update:lines"]);

const MIN_LINES = 1;
const MAX_LINES = 4;
const step = (by) => emit("update:lines", Math.min(MAX_LINES, Math.max(MIN_LINES, props.lines + by)));

watch(() => props.tabId, (id) => loadLyrics(id), { immediate: true });

const entry = computed(() => lyricsEntry(props.tabId));
// Only the sung lines: the gaps between verses aren't lines to show
const sung = computed(() => (entry.value.lyrics?.lines ?? []).filter((line) => line.text !== ""));
const synced = computed(() => entry.value.lyrics?.synced === true);
const offset = computed(() => Number(entry.value.lyrics?.offset) || 0);

// The last line whose start time has passed; -1 before the first line
const index = computed(() => {
    if (!synced.value || props.time === null) {
        return -1;
    }
    const now = props.time - offset.value;
    let found = -1;
    for (let i = 0; i < sung.value.length; i++) {
        if (sung.value[i].t <= now) {
            found = i;
        } else {
            break;
        }
    }
    return found;
});

const current = computed(() => (index.value >= 0 ? sung.value[index.value] : null));
// The lines after the current one, as many as are asked for. Before the first line is sung, the first ones coming up.
const upcoming = computed(() => Array.from({ length: Math.max(0, props.lines - 1) }, (_, k) => sung.value[index.value + 1 + k]?.text ?? ""));

// Why there is nothing to show, if there isn't
const message = computed(() => {
    const { status, error } = entry.value;
    if (status === "loading" || status === "fetching") {
        return "Looking for lyrics…";
    }
    if (status === "error") {
        return `Couldn't fetch lyrics: ${error}`;
    }
    if (sung.value.length === 0) {
        return "No lyrics found for this song.";
    }
    if (!synced.value) {
        return "These lyrics have no timing, so there is nothing to follow.";
    }
    if (props.time === null) {
        return "Choose an audio recording to follow along.";
    }
    return "";
});
</script>

<template>
    <div class="next-lyric">
        <p v-if="message" class="note">{{ message }}</p>
        <template v-else>
            <Transition name="line" mode="out-in">
                <div :key="'c' + index" class="current" :class="{ waiting: !current }">{{ current ? current.text : "♪" }}</div>
            </Transition>
            <Transition v-if="upcoming.length" name="line" mode="out-in">
                <div :key="'n' + index" class="upcoming">
                    <div v-for="(text, k) in upcoming" :key="k" class="next" :style="{ opacity: 0.6 - k * 0.12 }">{{ text }}</div>
                </div>
            </Transition>
        </template>
        <div class="lines-setting" title="How many lines of lyrics to show">
            <button :disabled="lines <= MIN_LINES" aria-label="Show fewer lines" @click="step(-1)">−</button>
            <span>{{ lines }} {{ lines === 1 ? "line" : "lines" }}</span>
            <button :disabled="lines >= MAX_LINES" aria-label="Show more lines" @click="step(1)">+</button>
        </div>
    </div>
</template>

<style scoped lang="scss">
.next-lyric {
    position: relative;
    // The text scales with the width of the widget, so a wide one is readable from across the room
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.15em;
    height: 100%;
    padding: 4px 22px;
}

.current {
    font-size: clamp(1.8rem, 4.2cqw, 3.8rem);
    font-weight: 700;
    line-height: 1.12;

    &.waiting {
        opacity: 0.4;
    }
}

.upcoming {
    display: flex;
    flex-direction: column;
    gap: 0.1em;
}

.next {
    min-height: 1.2em;
    font-size: clamp(1.25rem, 2.9cqw, 2.8rem);
    font-weight: 500;
    line-height: 1.15;
}

// A small stepper in the corner; quiet until the pointer is over the widget
.lines-setting {
    position: absolute;
    top: 4px;
    right: 8px;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.72rem;
    opacity: 0.35;
    transition: opacity 0.15s;

    button {
        width: 1.6em;
        height: 1.6em;
        padding: 0;
        border: 1px solid rgba(128, 128, 128, 0.5);
        border-radius: 50%;
        background: none;
        color: inherit;
        line-height: 1;
        cursor: pointer;

        &:disabled {
            opacity: 0.35;
            cursor: default;
        }
    }
}

.next-lyric:hover .lines-setting {
    opacity: 0.9;
}

.note {
    margin: 0;
    font-size: 1rem;
    opacity: 0.6;
}

// A line fades and slides up as it changes
.line-enter-active,
.line-leave-active {
    transition: opacity 0.18s, transform 0.18s;
}

.line-enter-from {
    opacity: 0;
    transform: translateY(0.25em);
}

.line-leave-to {
    opacity: 0;
    transform: translateY(-0.25em);
}
</style>
