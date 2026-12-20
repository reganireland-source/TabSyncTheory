<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { barSegments, chordAt } from "../theory/analyze.ts";
import { keyName } from "../theory/pitch.ts";

const props = defineProps({
    analysis: { type: Object, default: null },
    // { bar, tick }: where playback is
    position: { type: Object, default: () => ({ bar: 0, tick: 0 }) },
    // Setting: also write the roman numerals next to the chord names above the tab staff
    numeralsOnTab: { type: Boolean, default: false },
});
const emit = defineEmits(["seek", "update:numeralsOnTab"]);

// Fold chords that share a root within a bar (Dsus4 -> D, Dadd9 -> D) into the longer one
const simplify = ref(true);

const chords = computed(() => props.analysis?.chords ?? []);
const current = computed(() => (props.analysis ? chordAt(props.analysis, props.position.bar, props.position.tick) : null));
const currentIndex = computed(() => (current.value ? chords.value.indexOf(current.value) : -1));

// The next few chords after the current one, skipping rests
const upcoming = computed(() => {
    const out = [];
    for (let i = currentIndex.value + 1; i < chords.value.length && out.length < 3; i++) {
        if (chords.value[i].chord) {
            out.push(chords.value[i]);
        }
    }
    return out;
});

const keyOfCurrent = computed(() => {
    const seg = current.value ? props.analysis.key.segments[current.value.keySegment] : null;
    return seg ? keyName(seg.tonic, seg.mode) : "";
});

/** "1", "2½", "3½": where a chord starts in the bar, counted in beats. */
function beatLabel(at) {
    const whole = Math.floor(at + 1e-6);
    const frac = at - whole;
    const part = frac > 0.7 ? "¾" : frac > 0.4 ? "½" : frac > 0.2 ? "¼" : "";
    return `${whole}${part}`;
}

// One cell per bar: every chord that sounds in it, in time order, each with where it starts
const cells = computed(() => {
    if (!props.analysis) {
        return [];
    }
    const { bars, key } = props.analysis;
    return bars.map((bar) => {
        const segments = barSegments(props.analysis, bar, simplify.value);
        // The same chord all the way through from before: write "%" instead of repeating it
        const repeat = segments.length === 1 && segments[0].continued;
        const section = key.segments.findIndex((s) => s.startBar === bar.index);
        return {
            bar: bar.index,
            start: bar.start,
            segments: repeat ? [] : segments,
            keyChange: section > 0 ? key.segments[section] : null,
        };
    });
});

const chart = ref(null);
const cellEls = [];
let manualUntil = 0;
function onManualScroll() {
    manualUntil = Date.now() + 4000;
}
// Keep the current bar in view, unless the user is scrolling the chart themselves
watch(() => props.position.bar, async (bar) => {
    await nextTick();
    const el = cellEls[bar];
    const box = chart.value;
    if (!el || !box || Date.now() < manualUntil) {
        return;
    }
    const top = el.offsetTop; // the chart is the cell's offset parent
    if (top < box.scrollTop || top + el.clientHeight > box.scrollTop + box.clientHeight) {
        box.scrollTo({ top: top - box.clientHeight / 3, behavior: "smooth" });
    }
});

function seekTo(cell) {
    emit("seek", cell.start);
}

function segClass(seg) {
    return {
        continued: seg.continued,
        unsure: seg.region.confidence < 0.2,
        outside: !seg.region.diatonic,
        rest: !seg.region.chord,
    };
}

function segTitle(seg) {
    const r = seg.region;
    return `${r.name}${r.roman ? "  ·  " + r.roman : ""}  ·  from beat ${beatLabel(seg.at)}${seg.continued ? " (carried over from the bar before)" : ""}`;
}
</script>

<template>
    <div class="chord-widget">
        <p v-if="!analysis" class="note">Analysing the tab…</p>
        <p v-else-if="chords.length === 0" class="note">No chords found.</p>

        <template v-else>
            <div class="top">
                <div class="now">
                    <div class="label">Now</div>
                    <div class="big" :class="{ unsure: current && current.confidence < 0.2 }">
                        {{ current ? current.name : "–" }}
                        <span v-if="current && current.roman" class="big-roman">{{ current.roman }}</span>
                    </div>
                    <div class="sub" v-if="current && current.chord">
                        in {{ keyOfCurrent }}
                        <span v-if="!current.diatonic" class="outside-tag" :title="`Not in the scale of ${keyOfCurrent}`">outside key</span>
                    </div>
                </div>
                <div class="next" v-if="upcoming.length">
                    <div class="label">Next</div>
                    <div class="next-list">
                        <span v-for="(r, i) in upcoming" :key="i" class="next-chord" :class="{ outside: !r.diatonic }">
                            <span class="chord">{{ r.name }}</span>
                            <span class="roman">{{ r.roman }}</span>
                        </span>
                    </div>
                </div>
                <div class="options">
                    <label title="Treat Dsus4, Dadd9 and D inside one bar as a single D">
                        <input type="checkbox" v-model="simplify" />
                        Simplify
                    </label>
                    <label title="Write the roman numerals next to the chord names above the tab staff">
                        <input type="checkbox" :checked="numeralsOnTab" @change="emit('update:numeralsOnTab', $event.target.checked)" />
                        Numerals on tab
                    </label>
                </div>
            </div>

            <div ref="chart" class="chart" @wheel.passive="onManualScroll" @touchmove.passive="onManualScroll">
                <template v-for="cell in cells" :key="cell.bar">
                    <div v-if="cell.keyChange" class="key-change">
                        Key change: {{ keyName(cell.keyChange.tonic, cell.keyChange.mode) }}
                        <span v-if="cell.keyChange.relativeOfPrevious" class="rel">(relative, same notes)</span>
                    </div>
                    <!-- A div, not a button: a button as a grid item doesn't grow with wrapped content -->
                    <div
                        :ref="(el) => (cellEls[cell.bar] = el)"
                        class="cell"
                        :class="{ now: cell.bar === position.bar }"
                        role="button"
                        tabindex="0"
                        @click="seekTo(cell)"
                        @keydown.enter="seekTo(cell)"
                    >
                        <span class="num">{{ cell.bar + 1 }}</span>
                        <span v-if="cell.segments.length === 0" class="repeat" title="Same chord as the bar before">%</span>
                        <span
                            v-for="(seg, i) in cell.segments"
                            :key="i"
                            class="seg"
                            :class="segClass(seg)"
                            :style="{ flexGrow: seg.beats }"
                            :title="segTitle(seg)"
                        >
                            <span class="at">{{ beatLabel(seg.at) }}</span>
                            <span class="chord">{{ seg.region.name }}</span>
                            <span class="roman">{{ seg.region.roman ?? "" }}</span>
                        </span>
                    </div>
                </template>
            </div>
        </template>
    </div>
</template>

<style scoped lang="scss">
.chord-widget {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 10px 14px;
}

.label {
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    opacity: 0.6;
}

.top {
    flex: none;
    display: flex;
    align-items: flex-start;
    gap: 28px;
    margin-bottom: 10px;
}

.now .big {
    display: flex;
    align-items: baseline;
    gap: 12px;
    font-size: 2.2rem;
    font-weight: 600;
    line-height: 1.15;

    &.unsure {
        opacity: 0.6;
    }

    .big-roman {
        font-size: 1.6rem;
        font-weight: 400;
        opacity: 0.65;
    }
}

.now .sub {
    font-size: 0.85rem;
    opacity: 0.75;
}

.outside-tag {
    margin-left: 8px;
    padding: 0 6px;
    font-size: 0.65rem;
    border: 1px solid currentColor;
    border-radius: 8px;
    opacity: 0.8;
}

.next-list {
    display: flex;
    gap: 16px;
}

.next-chord {
    display: flex;
    flex-direction: column;
    line-height: 1.2;

    .chord {
        font-size: 1.25rem;
        font-weight: 600;
    }

    .roman {
        font-size: 0.8rem;
        opacity: 0.65;
    }

    &.outside .chord {
        font-style: italic;
    }
}

.options {
    margin-left: auto;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    font-size: 0.8rem;

    label {
        opacity: 0.8;
        cursor: pointer;
    }

    input {
        margin-right: 5px;
    }
}

.chart {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    position: relative; // so cell.offsetTop is measured from the chart
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
    // Rows must fit their content; with plain `auto` they came out one line tall and cells with
    // several chords overflowed into the row below.
    grid-auto-rows: max-content;
    gap: 4px;
    align-content: start;
}

.key-change {
    grid-column: 1 / -1;
    margin-top: 6px;
    padding: 2px 8px;
    font-size: 0.78rem;
    font-weight: 600;
    border-left: 3px solid rgb(80, 160, 255);
    background: rgba(80, 160, 255, 0.12);

    .rel {
        font-weight: 400;
        opacity: 0.7;
    }
}

.cell {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    min-height: 62px;
    padding: 15px 2px 5px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 6px;
    cursor: pointer;

    .num {
        position: absolute;
        top: 2px;
        left: 6px;
        font-size: 0.65rem;
        opacity: 0.5;
    }

    &:hover {
        background: rgba(128, 128, 128, 0.15);
    }

    &.now {
        border-color: rgb(80, 160, 255);
        background: rgba(80, 160, 255, 0.22);
    }
}

.repeat {
    padding: 6px 8px;
    font-size: 1.1rem;
    opacity: 0.4;
}

// One chord inside a bar: where it starts, its name, its numeral. Wider when it lasts longer.
.seg {
    display: flex;
    flex-direction: column;
    flex: 1 1 44px;
    min-width: 44px;
    padding: 0 6px;
    line-height: 1.2;
    border-left: 1px solid rgba(128, 128, 128, 0.3);

    &:first-of-type {
        border-left: 0;
    }

    .at {
        font-size: 0.58rem;
        opacity: 0.5;
    }

    .chord {
        font-size: 1.05rem;
        font-weight: 600;
    }

    .roman {
        font-size: 0.72rem;
        min-height: 0.9em;
        opacity: 0.65;
    }

    // Struck in the bar before and still ringing at the start of this one
    &.continued .chord {
        font-weight: 400;
        opacity: 0.6;
    }

    // Weak evidence for this label
    &.unsure {
        opacity: 0.6;
    }

    // Not in the scale of the key it sits in
    &.outside .chord {
        font-style: italic;
        text-decoration: underline dotted;
        text-underline-offset: 3px;
    }

    &.rest {
        opacity: 0.4;
    }
}

.note {
    margin: 4px 0;
    font-size: 0.85rem;
    opacity: 0.65;
}
</style>
