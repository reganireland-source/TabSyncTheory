<script setup>
import { computed, ref, watch } from "vue";
import { describePlan, normalisePlan, selectable, shortPartName, trackForBar } from "../theory/parts.ts";

/**
 * Which part the tab shows in each bar. Three ways to choose: stay on the one track picked in the track list, follow the
 * suggested plan (worked out from the track names and what each plays), or follow a custom part, which is a plan
 * the user wrote bar by bar. Any number of custom parts can be saved.
 */
const props = defineProps({
    modelValue: { type: Boolean, default: false },
    // PartTrack summaries of every track
    tracks: { type: Array, default: () => [] },
    barCount: { type: Number, default: 0 },
    // { plan, why } or null when there is nothing to suggest
    suggestion: { type: Object, default: null },
    // { mode: "off" | "auto" | "custom", customId, custom: [{ id, name, plan }] }
    parts: { type: Object, required: true },
    currentBar: { type: Number, default: 0 },
});
const emit = defineEmits(["update:modelValue", "update:parts"]);

const COLORS = ["#4c8dff", "#e8a33d", "#3fb97a", "#d65db1", "#2bb7c9", "#e0605a", "#9b7be0", "#a3b83a"];
const colorOf = (track) => COLORS[track % COLORS.length];

const choices = computed(() => selectable(props.tracks));
const fullName = (track) => props.tracks.find((t) => t.index === track)?.name ?? `Track ${track + 1}`;
const nameOf = (track) => shortPartName(fullName(track));
const lines = (plan) => describePlan(plan, props.tracks, props.barCount);

// The editor works on a copy until Save
const editing = ref(null); // { id: string | null, name, segments: [{ fromBar, track }] } (fromBar is 1-based here)

const stripOf = (plan) => Array.from({ length: props.barCount }, (_, bar) => trackForBar(plan, bar, choices.value[0]?.index ?? 0));

function setParts(next) {
    emit("update:parts", { ...props.parts, ...next });
}

function choose(mode, customId = null) {
    setParts({ mode, customId });
}

function startEditing(custom) {
    const plan = custom?.plan ?? props.suggestion?.plan ?? { segments: [{ fromBar: 0, track: choices.value[0]?.index ?? 0 }] };
    editing.value = {
        id: custom?.id ?? null,
        name: custom?.name ?? `Custom part ${props.parts.custom.length + 1}`,
        segments: plan.segments.map((s) => ({ fromBar: s.fromBar + 1, track: s.track })),
    };
}

function addChange() {
    const segs = editing.value.segments;
    const last = segs[segs.length - 1];
    const at = Math.min(props.barCount, Math.max((last?.fromBar ?? 0) + 1, props.currentBar + 1));
    segs.push({ fromBar: at, track: last?.track ?? choices.value[0]?.index ?? 0 });
}

const editedPlan = computed(() => {
    if (!editing.value) {
        return { segments: [] };
    }
    return normalisePlan(
        { segments: editing.value.segments.map((s) => ({ fromBar: Number(s.fromBar) - 1, track: Number(s.track) })) },
        props.barCount,
        choices.value.map((t) => t.index),
    );
});

function save() {
    const e = editing.value;
    const name = e.name.trim() || "Custom part";
    const plan = editedPlan.value;
    const id = e.id ?? `part-${Date.now().toString(36)}`;
    const custom = e.id ? props.parts.custom.map((c) => (c.id === id ? { id, name, plan } : c)) : [...props.parts.custom, { id, name, plan }];
    setParts({ custom, mode: "custom", customId: id });
    editing.value = null;
}

function remove(custom) {
    const custom2 = props.parts.custom.filter((c) => c.id !== custom.id);
    const wasActive = props.parts.mode === "custom" && props.parts.customId === custom.id;
    setParts({ custom: custom2, ...(wasActive ? { mode: "off", customId: null } : {}) });
}

const close = () => {
    editing.value = null;
    emit("update:modelValue", false);
};

watch(
    () => props.modelValue,
    (open) => {
        if (!open) {
            editing.value = null;
        }
    },
);
</script>

<template>
    <Teleport to="body">
        <div v-if="modelValue" class="parts-backdrop" @click.self="close()" @keydown.esc="close()">
            <div class="parts-dialog" role="dialog" aria-modal="true" aria-label="Parts" tabindex="-1">
                <header>
                    <h3>Parts</h3>
                    <button class="close" title="Close" @click="close()">×</button>
                </header>
                <p class="lede">Choose which track the tab shows, and when it should change to another. Playback sound is separate: mute or solo tracks in the track list.</p>

                <!-- The editor for one custom part -->
                <section v-if="editing" class="editor">
                    <label class="name">Name <input v-model="editing.name" class="form-control form-control-sm" maxlength="40" /></label>

                    <div class="strip" title="Each block is a bar, coloured by the track it shows">
                        <span v-for="(track, bar) in stripOf(editedPlan)" :key="bar" class="cell" :style="{ background: colorOf(track) }" :title="`Bar ${bar + 1}: ${nameOf(track)}`"></span>
                    </div>

                    <div class="changes">
                        <div v-for="(seg, i) in editing.segments" :key="i" class="change">
                            <span>{{ i === 0 ? "Start on" : "From bar" }}</span>
                            <input v-if="i > 0" v-model.number="seg.fromBar" type="number" min="2" :max="barCount" class="form-control form-control-sm bar" />
                            <span v-else class="bar one">bar 1</span>
                            <select v-model.number="seg.track" class="form-select form-select-sm">
                                <option v-for="t in choices" :key="t.index" :value="t.index" :title="t.name">{{ shortPartName(t.name) }}</option>
                            </select>
                            <button v-if="i > 0" class="btn btn-sm btn-link text-danger" title="Remove this change" @click="editing.segments.splice(i, 1)">Remove</button>
                        </div>
                    </div>

                    <div class="actions">
                        <button class="btn btn-sm btn-outline-secondary" @click="addChange()">+ Change part</button>
                        <button v-if="suggestion" class="btn btn-sm btn-link" @click="editing.segments = suggestion.plan.segments.map((s) => ({ fromBar: s.fromBar + 1, track: s.track }))">Start again from the suggestion</button>
                        <span class="spacer"></span>
                        <button class="btn btn-sm btn-outline-secondary" @click="editing = null">Cancel</button>
                        <button class="btn btn-sm btn-primary" @click="save()">Save</button>
                    </div>
                </section>

                <!-- The choices -->
                <section v-else class="choices">
                    <label class="choice" :class="{ on: parts.mode === 'off' }">
                        <input type="radio" name="parts" :checked="parts.mode === 'off'" @change="choose('off')" />
                        <div>
                            <strong>One track</strong>
                            <div class="detail">Stay on the track picked in the track list.</div>
                        </div>
                    </label>

                    <label class="choice" :class="{ on: parts.mode === 'auto', disabled: !suggestion }">
                        <input type="radio" name="parts" :checked="parts.mode === 'auto'" :disabled="!suggestion" @change="choose('auto')" />
                        <div>
                            <strong>Suggested <span class="tag">auto</span></strong>
                            <template v-if="suggestion">
                                <div class="strip"><span v-for="(track, bar) in stripOf(suggestion.plan)" :key="bar" class="cell" :style="{ background: colorOf(track) }" :title="`Bar ${bar + 1}: ${nameOf(track)}`"></span></div>
                                <ul class="plan">
                                    <li v-for="line in lines(suggestion.plan)" :key="line">{{ line }}</li>
                                </ul>
                                <div class="detail">{{ suggestion.why.join(" ") }}</div>
                            </template>
                            <div v-else class="detail">There is no guitar part to suggest from.</div>
                        </div>
                    </label>

                    <label v-for="c in parts.custom" :key="c.id" class="choice" :class="{ on: parts.mode === 'custom' && parts.customId === c.id }">
                        <input type="radio" name="parts" :checked="parts.mode === 'custom' && parts.customId === c.id" @change="choose('custom', c.id)" />
                        <div class="grow">
                            <strong>{{ c.name }}</strong>
                            <div class="strip"><span v-for="(track, bar) in stripOf(c.plan)" :key="bar" class="cell" :style="{ background: colorOf(track) }" :title="`Bar ${bar + 1}: ${nameOf(track)}`"></span></div>
                            <ul class="plan">
                                <li v-for="line in lines(c.plan)" :key="line">{{ line }}</li>
                            </ul>
                        </div>
                        <div class="row-actions">
                            <button class="btn btn-sm btn-outline-secondary" @click.prevent="startEditing(c)">Edit</button>
                            <button class="btn btn-sm btn-link text-danger" @click.prevent="remove(c)">Delete</button>
                        </div>
                    </label>

                    <button class="btn btn-sm btn-outline-primary new" @click="startEditing(null)">+ New custom part</button>
                </section>

                <footer class="legend">
                    <span v-for="t in choices" :key="t.index" class="chip" :title="t.name"><i :style="{ background: colorOf(t.index) }"></i>{{ shortPartName(t.name) }}</span>
                </footer>
            </div>
        </div>
    </Teleport>
</template>

<style scoped lang="scss">
.parts-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgba(0, 0, 0, 0.55);
}

.parts-dialog {
    width: min(640px, 100%);
    max-height: 90vh;
    overflow: auto;
    padding: 14px 18px 12px;
    border: 1px solid rgba(128, 128, 128, 0.35);
    border-radius: 12px;
    background: var(--bs-body-bg, #212529);
    color: var(--bs-body-color, #dee2e6);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;

        h3 {
            margin: 0;
            font-size: 1.15rem;
        }

        .close {
            border: 0;
            background: none;
            color: inherit;
            font-size: 1.6rem;
            line-height: 1;
            cursor: pointer;
            opacity: 0.7;
        }
    }

    .lede {
        margin: 4px 0 10px;
        font-size: 0.85rem;
        opacity: 0.75;
    }
}

.choices {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.choice {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 9px;
    cursor: pointer;

    &.on {
        border-color: rgb(80, 160, 255);
        background: rgba(80, 160, 255, 0.1);
    }

    &.disabled {
        opacity: 0.5;
        cursor: default;
    }

    input[type="radio"] {
        margin-top: 4px;
    }

    .grow {
        flex: 1;
    }

    .detail {
        font-size: 0.82rem;
        opacity: 0.75;
    }

    .tag {
        margin-left: 4px;
        padding: 0 6px;
        border-radius: 8px;
        background: rgba(128, 128, 128, 0.25);
        font-size: 0.7rem;
        font-weight: 500;
    }

    .row-actions {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
    }
}

.plan {
    margin: 4px 0;
    padding-left: 1.1em;
    font-size: 0.85rem;
}

.strip {
    display: flex;
    gap: 1px;
    height: 12px;
    margin: 6px 0 2px;
    overflow: hidden;
    border-radius: 3px;

    .cell {
        flex: 1;
        min-width: 1px;
    }
}

.new {
    align-self: flex-start;
}

.editor {
    display: flex;
    flex-direction: column;
    gap: 8px;

    .name {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 0.85rem;

        input {
            max-width: 260px;
        }
    }

    .change {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 4px;
        font-size: 0.85rem;

        .bar {
            width: 5.5em;

            &.one {
                padding: 0 6px;
            }
        }

        select {
            flex: 1;
            max-width: 280px;
        }
    }

    .actions {
        display: flex;
        align-items: center;
        gap: 8px;

        .spacer {
            flex: 1;
        }
    }
}

.legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin-top: 12px;
    padding-top: 8px;
    border-top: 1px solid rgba(128, 128, 128, 0.25);
    font-size: 0.78rem;
    opacity: 0.85;

    .chip i {
        display: inline-block;
        width: 10px;
        height: 10px;
        margin-right: 5px;
        border-radius: 2px;
    }
}
</style>
