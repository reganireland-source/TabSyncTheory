<script setup>
import { computed } from "vue";
import { DEGREE_COLORS, OUTSIDE_COLOR } from "../theory/roles.ts";

const props = defineProps({
    // How each staff is coloured: "chord" | "key" | "string" | "none"
    modes: { type: Object, required: true },
    // The note-name staff only exists when the toolbar's Note names button is on
    noteNames: { type: Boolean, default: false },
});
const emit = defineEmits(["update:modes"]);

const schemes = [
    { value: "chord", label: "Role in the chord" },
    { value: "key", label: "Degree in the key" },
    { value: "string", label: "String (original)" },
    { value: "none", label: "No colour" },
];

function set(staff, value) {
    emit("update:modes", { ...props.modes, [staff]: value });
}

// The same seven colours mean "1st ... 7th" in both views
const chordLegend = [
    { n: 1, label: "Root" },
    { n: 3, label: "3rd" },
    { n: 5, label: "5th" },
    { n: 7, label: "7th" },
    { n: 2, label: "9th / 2nd" },
    { n: 4, label: "11th / 4th" },
    { n: 6, label: "13th / 6th" },
];
const keyLegend = [
    { n: 1, label: "Tonic" },
    { n: 2, label: "2nd" },
    { n: 3, label: "3rd" },
    { n: 4, label: "4th" },
    { n: 5, label: "5th" },
    { n: 6, label: "6th" },
    { n: 7, label: "7th" },
];

function legendFor(mode) {
    if (mode === "chord") {
        return { rows: chordLegend, outside: "Not in the chord" };
    }
    if (mode === "key") {
        return { rows: keyLegend, outside: "Outside the key" };
    }
    return null;
}

// A flat or sharp before a note: lowered or raised from the major-scale degree its colour names
const alterations = [
    { n: 3, mark: "♭", label: "Minor 3rd" },
    { n: 5, mark: "♭", label: "Diminished 5th" },
    { n: 5, mark: "♯", label: "Augmented 5th" },
    { n: 7, mark: "♭", label: "Flat 7th (dominant)" },
    { n: 7, mark: "♭♭", label: "Diminished 7th" },
    { n: 2, mark: "♭", label: "Flat 9th" },
];
const showAlterations = computed(() => ["chord", "key"].includes(props.modes.tab) || ["chord", "key"].includes(props.modes.notes));

const staves = computed(() => [
    { id: "tab", title: "Tab staff", mode: props.modes.tab, legend: legendFor(props.modes.tab), available: true },
    { id: "notes", title: "Note-name staff", mode: props.modes.notes, legend: legendFor(props.modes.notes), available: props.noteNames },
]);
</script>

<template>
    <div class="legend-widget">
        <section v-for="staff in staves" :key="staff.id">
            <div class="head">
                <span class="title">{{ staff.title }}</span>
                <select :value="staff.mode" :aria-label="`${staff.title} colouring`" @change="set(staff.id, $event.target.value)">
                    <option v-for="scheme in schemes" :key="scheme.value" :value="scheme.value">{{ scheme.label }}</option>
                </select>
            </div>

            <p v-if="!staff.available" class="note">Turn on <strong>Note names</strong> in the Tab widget to show this staff.</p>
            <ul v-else-if="staff.legend" class="chips">
                <li v-for="row in staff.legend.rows" :key="row.n">
                    <span class="dot" :style="{ background: DEGREE_COLORS[row.n - 1] }">{{ row.n }}</span>{{ row.label }}
                </li>
                <li class="outside"><span class="dot" :style="{ background: OUTSIDE_COLOR }"></span>{{ staff.legend.outside }}</li>
            </ul>
            <p v-else-if="staff.mode === 'string'" class="note">One colour per string.</p>
            <p v-else class="note">Notes keep the default colour.</p>
        </section>

        <section v-if="showAlterations">
            <div class="head">
                <span class="title">Flats and sharps</span>
                <span class="hint">same colour, lowered or raised: a lime ♭ is a minor 3rd</span>
            </div>
            <ul class="chips">
                <li v-for="a in alterations" :key="a.label">
                    <span class="pill" :style="{ background: DEGREE_COLORS[a.n - 1] }"><sup>{{ a.mark }}</sup>{{ a.n }}</span>{{ a.label }}
                </li>
            </ul>
        </section>
    </div>
</template>

<style scoped lang="scss">
.legend-widget {
    padding: 6px 14px 8px;
    display: flex;
    flex-direction: column;
    gap: 5px;
}

.head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 2px;

    .title {
        font-size: 0.68rem;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        opacity: 0.6;
    }

    .hint {
        font-size: 0.7rem;
        opacity: 0.5;
    }

    select {
        max-width: 60%;
        padding: 0 4px;
        font-size: 0.75rem;
        color: inherit;
        background: rgba(128, 128, 128, 0.15);
        border: 1px solid rgba(128, 128, 128, 0.4);
        border-radius: 4px;

        option {
            color: #222;
        }
    }
}

// Each entry is a small chip, and they flow along the line instead of sitting in a grid of empty cells
.chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 1px 8px 1px 2px;
        border-radius: 999px;
        background: rgba(128, 128, 128, 0.14);
        font-size: 0.76rem;
        white-space: nowrap;
    }
}

.dot {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    color: #fff;
    font-size: 0.64rem;
    font-weight: 700;
}

.pill {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 25px;
    height: 17px;
    padding: 0 5px;
    border-radius: 9px;
    color: #fff;
    font-size: 0.64rem;
    font-weight: 700;

    sup {
        margin-right: 1px;
        font-size: 0.75em;
    }
}

.note {
    margin: 2px 0;
    font-size: 0.78rem;
    opacity: 0.65;
}
</style>
