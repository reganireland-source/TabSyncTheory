<script setup>
import { computed } from "vue";
import { segmentAtBar } from "../theory/key.ts";
import { keyName, mod12, spellScale } from "../theory/pitch.ts";
import { DEGREE_COLORS } from "../theory/roles.ts";

const props = defineProps({
    analysis: { type: Object, default: null },
    // { bar, tick }: where playback is
    position: { type: Object, default: () => ({ bar: 0, tick: 0 }) },
    // Setting: check an unclear key against the bass, keys and rhythm parts
    crossCheck: { type: Boolean, default: true },
    // Semitones from the sound to the guitar shapes (a guitar tuned down a semitone: 1), and which of the two the
    // names on screen are: "shapes" or "concert"
    shift: { type: Number, default: 0 },
    view: { type: String, default: "shapes" },
});
const emit = defineEmits(["seek", "update:crossCheck"]);

const key = computed(() => props.analysis?.key ?? null);
const current = computed(() => (key.value ? segmentAtBar(key.value, props.position.bar) : null));
const currentIndex = computed(() => (current.value ? key.value.segments.indexOf(current.value) : -1));

const scale = computed(() => (current.value ? spellScale(current.value.tonic, current.value.mode) : []));

// The relative major/minor shares every note: C major <-> A minor
const relative = computed(() => {
    const k = current.value;
    if (!k) {
        return null;
    }
    return k.mode === "major" ? { tonic: mod12(k.tonic + 9), mode: "minor" } : { tonic: mod12(k.tonic + 3), mode: "major" };
});

// The same key named the other way: what it sounds like if the names are the shapes, and the reverse
const otherName = computed(() => {
    const k = current.value;
    if (!k || props.shift === 0) {
        return "";
    }
    return keyName(mod12(k.tonic + (props.view === "shapes" ? -props.shift : props.shift)), k.mode);
});

const tuningNote = computed(() => {
    const n = Math.abs(props.shift);
    const unit = n === 1 ? "semitone" : "semitones";
    return props.shift > 0 ? `guitar tuned down ${n} ${unit}` : `shapes sound ${n} ${unit} higher (capo or tuned up)`;
});

// Below this, the best key is not a safe call and the runner-up is shown beside it
const SURE = 0.85;
const pct = (p) => `${Math.round(p * 100)}%`;
const unsure = (seg) => !!seg && seg.likely?.length > 1 && seg.likely[0].p < SURE;

function confidenceLabel(c) {
    return c >= 0.6 ? "clear" : c >= 0.3 ? "fairly clear" : "ambiguous";
}

// What the tab file itself declares, shown only when it disagrees with what the notes say
const declaredNote = computed(() => {
    const declared = props.analysis?.declaredKey;
    const overall = key.value?.overall;
    if (!declared || !overall) {
        return null;
    }
    const same = declared.tonic === overall.tonic && declared.mode === overall.mode;
    const relativeKey = declared.mode !== overall.mode &&
        (declared.mode === "major" ? mod12(declared.tonic + 9) === overall.tonic : mod12(declared.tonic + 3) === overall.tonic);
    return same || relativeKey ? null : keyName(declared.tonic, declared.mode);
});

function sectionLabel(seg) {
    return seg.startBar === seg.endBar ? `Bar ${seg.startBar + 1}` : `Bars ${seg.startBar + 1}–${seg.endBar + 1}`;
}

function seekTo(seg) {
    emit("seek", props.analysis.bars[seg.startBar].start);
}
</script>

<template>
    <div class="key-widget">
        <p v-if="!analysis" class="note">Analysing the tab…</p>
        <p v-else-if="!current" class="note">No notes to find a key from.</p>

        <div v-else class="cols">
            <!-- Left: the key, how sure we are, and its notes -->
            <div class="now">
                <div class="title">
                    <span class="name">{{ keyName(current.tonic, current.mode) }}</span>
                    <span v-if="shift !== 0" class="view" :title="view === 'shapes' ? 'Named as a guitarist plays it, as if the guitar were in standard tuning' : 'Named as it sounds'">
                        {{ view === "shapes" ? "as played" : "concert pitch" }}
                    </span>
                    <span class="confidence" :title="`How clearly this key beats the next best: ${Math.round(current.confidence * 100)}%`">
                        <span class="bar"><span class="fill" :style="{ width: pct(unsure(current) ? current.likely[0].p : current.confidence) }"></span></span>
                        {{ unsure(current) ? "not certain" : confidenceLabel(current.confidence) }}
                    </span>
                </div>

                <div class="scale" title="Notes of the key, tonic first">
                    <span v-for="(note, i) in scale" :key="i" class="degree" :class="{ tonic: i === 0 }" :style="{ borderTopColor: DEGREE_COLORS[i] }">
                        <span class="num">{{ i + 1 }}</span>
                        {{ note }}
                    </span>
                </div>

                <div v-if="shift !== 0" class="tuning" :title="tuningNote">
                    <strong>{{ view === "shapes" ? "Concert pitch" : "As played" }}:</strong> {{ otherName }}
                    <span class="why">({{ tuningNote }})</span>
                </div>

                <!-- Not a definite call: the two likeliest readings, with a rough chance for each -->
                <div v-if="unsure(current)" class="likely" title="Rough chances, from how well the notes (and, where it helps, the chords) fit each key. Music is not always one key.">
                    <div v-for="(k, i) in current.likely" :key="i" class="option" :class="{ first: i === 0 }">
                        <span class="k">{{ keyName(k.tonic, k.mode) }}</span>
                        <span class="meter"><span class="fill" :style="{ width: pct(k.p) }"></span></span>
                        <span class="p">{{ pct(k.p) }}</span>
                    </div>
                </div>

                <div class="facts">
                    <span v-if="relative">Same notes as {{ keyName(relative.tonic, relative.mode) }}</span>
                    <span
                        v-if="current.crossChecked"
                        title="The whole mix left this stretch unclear, so the bass, keys, strings and rhythm parts were consulted too"
                    >· cross-checked with the backing parts</span>
                </div>
            </div>

            <!-- Right: where the key changes, and the settings -->
            <div class="song">
                <div class="head">{{ key.modulates ? "Key changes" : "Whole song" }}</div>
                <div v-if="!key.modulates" class="note">
                    {{ keyName(key.overall.tonic, key.overall.mode) }} throughout, no key change found.
                    <template v-if="unsure(key.overall)">Or {{ keyName(key.overall.likely[1].tonic, key.overall.likely[1].mode) }} ({{ pct(key.overall.likely[1].p) }}).</template>
                </div>
                <button
                    v-for="(seg, i) in key.segments"
                    :key="i"
                    class="section"
                    :class="{ active: i === currentIndex }"
                    @click="seekTo(seg)"
                >
                    <span class="where">{{ sectionLabel(seg) }}</span>
                    <span class="which">{{ keyName(seg.tonic, seg.mode) }}</span>
                    <span v-if="unsure(seg)" class="or" title="The next most likely reading of this section">or {{ keyName(seg.likely[1].tonic, seg.likely[1].mode) }} {{ pct(seg.likely[1].p) }}</span>
                    <span v-if="seg.relativeOfPrevious" class="tag" title="Same notes as the section before, a different home note">relative</span>
                </button>

                <label
                    class="setting"
                    :class="{ off: !analysis.crossCheckPossible && crossCheck }"
                    :title="'When the key is unclear (a solo, say), also listen to the bass, keys, strings and rhythm parts.' + (!analysis.crossCheckPossible && crossCheck ? ' This tab has no separate backing and lead parts, so nothing to compare.' : '')"
                >
                    <input type="checkbox" :checked="crossCheck" @change="emit('update:crossCheck', $event.target.checked)" />
                    Cross-check key with the backing parts
                </label>
                <p v-if="declaredNote" class="note small">The tab file says {{ declaredNote }}, often just left at its default.</p>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.key-widget {
    container-type: inline-size;
    padding: 8px 14px 10px;
}

// Two columns when there is room, one when the widget is narrow
.cols {
    display: grid;
    grid-template-columns: 1fr;
    gap: 10px 22px;

    @container (min-width: 520px) {
        grid-template-columns: auto 1fr;
    }
}

.head {
    margin-bottom: 3px;
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    opacity: 0.6;
}

.title {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 2px 12px;
    margin-bottom: 6px;

    .name {
        font-size: 1.45rem;
        font-weight: 600;
        line-height: 1.15;
    }
}

.view {
    padding: 0 7px;
    border: 1px solid rgba(128, 128, 128, 0.45);
    border-radius: 999px;
    font-size: 0.68rem;
    letter-spacing: 0.03em;
    opacity: 0.8;
}

.tuning {
    margin-top: 5px;
    font-size: 0.8rem;

    .why {
        opacity: 0.6;
        font-size: 0.72rem;
    }
}

.confidence {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    opacity: 0.75;

    .bar {
        width: 46px;
        height: 4px;
        border-radius: 2px;
        background: rgba(128, 128, 128, 0.3);
        overflow: hidden;
    }

    .fill {
        display: block;
        height: 100%;
        background: rgb(80, 160, 255);
    }
}

.scale {
    display: flex;
    gap: 4px;

    .degree {
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 32px;
        padding: 1px 5px 2px;
        border-radius: 6px;
        border-top: 3px solid transparent; // the degree's colour, the same one used on the staves
        background: rgba(128, 128, 128, 0.15);
        font-size: 0.88rem;
        font-weight: 600;
        line-height: 1.25;

        .num {
            font-size: 0.6rem;
            font-weight: 400;
            opacity: 0.6;
        }

        &.tonic {
            background: rgba(80, 160, 255, 0.35);
        }
    }
}

.likely {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 6px;

    .option {
        display: grid;
        grid-template-columns: 7.5em 70px 3em;
        align-items: center;
        gap: 8px;
        font-size: 0.8rem;
        opacity: 0.7;

        &.first {
            opacity: 1;
            font-weight: 600;
        }
    }

    .meter {
        height: 5px;
        border-radius: 3px;
        background: rgba(128, 128, 128, 0.3);
        overflow: hidden;
    }

    .fill {
        display: block;
        height: 100%;
        background: rgb(80, 160, 255);
    }

    .p {
        text-align: right;
        font-variant-numeric: tabular-nums;
    }
}

.facts {
    margin-top: 5px;
    font-size: 0.75rem;
    opacity: 0.65;

    span + span {
        margin-left: 4px;
    }
}

.song {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.section {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 2px 8px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;

    .where {
        flex: none;
        width: 90px;
        font-size: 0.78rem;
        opacity: 0.7;
    }

    .which {
        font-weight: 600;
    }

    .or {
        font-size: 0.7rem;
        opacity: 0.6;
    }

    .tag {
        margin-left: auto;
        font-size: 0.65rem;
        padding: 0 6px;
        border: 1px solid rgba(128, 128, 128, 0.5);
        border-radius: 8px;
        opacity: 0.7;
    }

    &:hover {
        background: rgba(128, 128, 128, 0.15);
    }

    &.active {
        background: rgba(80, 160, 255, 0.25);
    }
}

.setting {
    margin-top: 4px;
    font-size: 0.78rem;
    cursor: pointer;

    input {
        margin-right: 6px;
    }

    &.off {
        opacity: 0.6;
    }
}

.note {
    margin: 2px 0;
    font-size: 0.82rem;
    opacity: 0.65;

    &.small {
        font-size: 0.72rem;
    }
}
</style>
