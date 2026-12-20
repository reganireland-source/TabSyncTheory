<script setup>
import { layoutModes, widgetDefs } from "../widgets/registry.ts";
import SymbolIcon from "./SymbolIcon.vue";

defineProps({
    // Ids of the widgets that are on the page now
    active: { type: Array, required: true },
    // Which layout this is: "learn" or "perform"
    mode: { type: String, default: "learn" },
    // A layout has been saved for this song and mode, so there is something to reset
    canReset: { type: Boolean, default: false },
    // The two tab display options, also switchable inside the Tab widget; both places share one state
    chordsOnTab: { type: Boolean, default: false },
    noteNames: { type: Boolean, default: false },
    // Semitones between how the guitar sounds and its shapes (0 in standard tuning, when there is nothing to choose)
    tuningShift: { type: Number, default: 0 },
    // How keys and chords are named: "shapes" (as played) or "concert" (as heard)
    keyView: { type: String, default: "shapes" },
    // A part plan is steering which track the tab shows
    partsOn: { type: Boolean, default: false },
});
const emit = defineEmits(["openParts", "toggle", "reset", "update:mode", "update:keyView", "toggleChordsOnTab", "toggleNoteNames"]);
</script>

<template>
    <nav class="widget-bar" aria-label="Layout and widgets">
        <!-- Two layouts per song -->
        <div class="modes" role="group" aria-label="Layout">
            <button
                v-for="m in layoutModes"
                :key="m.id"
                class="icon mode"
                :class="{ on: mode === m.id }"
                :aria-pressed="mode === m.id"
                :title="m.hint"
                @click="emit('update:mode', m.id)"
            >
                <SymbolIcon :name="m.id" :size="28" />
                <span class="cap">{{ m.title }}</span>
            </button>
        </div>

        <span class="divider" aria-hidden="true"></span>

        <!-- Each widget: vivid when it is on the page, dimmed when it is not -->
        <div class="widgets" role="group" aria-label="Widgets">
            <button
                v-for="def in widgetDefs"
                :key="def.id"
                class="icon"
                :class="{ on: active.includes(def.id), locked: !def.removable }"
                role="switch"
                :aria-checked="active.includes(def.id)"
                :disabled="!def.removable"
                :title="def.removable ? (active.includes(def.id) ? `Hide ${def.title}` : `Show ${def.title}`) : `${def.title} is always shown`"
                @click="emit('toggle', def.id)"
            >
                <SymbolIcon :name="def.id" :size="28" />
                <span class="cap">{{ def.title }}</span>
            </button>
            <!-- Which track the tab shows, bar by bar: opens a dialog -->
            <button class="icon" :class="{ on: partsOn }" title="Parts: choose which track the tab shows, and when it changes (lead to solo and back)" @click="emit('openParts')">
                <SymbolIcon name="parts" :size="28" />
                <span class="cap">Parts</span>
            </button>
        </div>

        <span class="divider" aria-hidden="true"></span>

        <!-- What the tab itself shows: the same switches as in the Tab widget -->
        <div class="widgets" role="group" aria-label="Tab display">
            <button class="icon" :class="{ on: chordsOnTab }" role="switch" :aria-checked="chordsOnTab" title="Chord names above the tab staff: amber ones were worked out from the notes, the others are written in the tab" @click="emit('toggleChordsOnTab')">
                <SymbolIcon name="chordNames" :size="28" />
                <span class="cap">Chord names</span>
            </button>
            <button class="icon" :class="{ on: noteNames }" role="switch" :aria-checked="noteNames" title="Note names on a staff under the tab" @click="emit('toggleNoteNames')">
                <SymbolIcon name="noteNames" :size="28" />
                <span class="cap">Note names</span>
            </button>
        </div>

        <!-- Only for a guitar that is not in standard tuning: name keys and chords as played, or as they sound -->
        <template v-if="tuningShift !== 0">
            <span class="divider" aria-hidden="true"></span>
            <div class="naming" role="group" aria-label="How keys and chords are named">
                <span class="naming-label">Names</span>
                <div class="seg">
                    <button
                        :class="{ on: keyView === 'shapes' }"
                        :aria-pressed="keyView === 'shapes'"
                        title="As a guitarist plays them: keys and chords named as if the guitar were in standard tuning"
                        @click="emit('update:keyView', 'shapes')"
                    >
                        Shapes
                    </button>
                    <button
                        :class="{ on: keyView === 'concert' }"
                        :aria-pressed="keyView === 'concert'"
                        title="As they sound: the actual key you hear (concert pitch)"
                        @click="emit('update:keyView', 'concert')"
                    >
                        Concert
                    </button>
                </div>
            </div>
        </template>

        <button v-if="canReset" class="reset" title="Put this layout back where it started" @click="emit('reset')">Reset layout</button>
    </nav>
</template>

<style scoped lang="scss">
$accent: rgb(80, 160, 255);

.widget-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: center;
    gap: 6px 14px;
    margin: 2px 0 10px;
}

.modes {
    display: flex;
    gap: 2px;
    padding: 3px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 12px;
    background: rgba(128, 128, 128, 0.08);
}

.widgets {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
}

.divider {
    align-self: stretch;
    width: 1px;
    margin: 4px 0;
    background: rgba(128, 128, 128, 0.3);
}

.icon {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 5px 9px 4px;
    border: 0;
    border-radius: 9px;
    background: none;
    color: inherit;
    cursor: pointer;
    transition: transform 0.12s, background-color 0.15s;

    // The icon itself carries the state: full colour when on, faded and grey when off
    :deep(.symbol) {
        transition: filter 0.18s, opacity 0.18s;
    }

    .cap {
        font-size: 0.66rem;
        letter-spacing: 0.04em;
        transition: opacity 0.18s;
    }

    &:not(.on) {
        :deep(.symbol) {
            filter: grayscale(1);
            opacity: 0.4;
        }

        .cap {
            opacity: 0.45;
        }
    }

    &.on {
        :deep(.symbol) {
            filter: none;
        }

        .cap {
            font-weight: 600;
        }

        // A bar under the name, so "on" does not depend on colour alone
        &::after {
            content: "";
            position: absolute;
            left: 22%;
            right: 22%;
            bottom: 0;
            height: 2px;
            border-radius: 1px;
            background: $accent;
        }
    }

    &:hover:not(:disabled) {
        transform: translateY(-2px);
        background: rgba(128, 128, 128, 0.14);

        &:not(.on) :deep(.symbol) {
            filter: grayscale(0.3);
            opacity: 0.8;
        }
    }

    &.locked {
        cursor: default;
    }

    &:focus-visible {
        outline: 2px solid $accent;
        outline-offset: 1px;
    }

    &.mode :deep(.symbol) {
        // The mode that is active is bigger news than a widget being on, so it keeps its colour but gets no glow
        filter: none;
    }

    &.mode:not(.on) :deep(.symbol) {
        filter: grayscale(1);
        opacity: 0.4;
    }

    &.mode.on {
        background: rgba(80, 160, 255, 0.16);
    }
}

.naming {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 2px 4px 0;

    .naming-label {
        font-size: 0.66rem;
        letter-spacing: 0.04em;
        opacity: 0.6;
    }

    .seg {
        display: flex;
        padding: 2px;
        border: 1px solid rgba(128, 128, 128, 0.3);
        border-radius: 999px;

        button {
            padding: 2px 12px;
            border: 0;
            border-radius: 999px;
            background: none;
            color: inherit;
            font-size: 0.75rem;
            opacity: 0.55;
            cursor: pointer;

            &.on {
                background: rgba(80, 160, 255, 0.28);
                opacity: 1;
                font-weight: 600;
            }

            &:hover {
                opacity: 1;
            }
        }
    }
}

.reset {
    align-self: center;
    padding: 3px 12px;
    border: 1px solid rgba(128, 128, 128, 0.35);
    border-radius: 999px;
    background: none;
    color: inherit;
    font-size: 0.75rem;
    opacity: 0.7;
    cursor: pointer;

    &:hover {
        opacity: 1;
    }
}
</style>
