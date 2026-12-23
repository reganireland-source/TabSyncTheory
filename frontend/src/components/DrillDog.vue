<script setup>
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { baseURL } from "../app.js";
import { notify } from "../notify.js";

/**
 * The Drill Dog section of the tabs page: the Drill Me Dog button, category filter, and the drills with the BPM reached.
 * See docs/DRILL_DOG.md.
 */
const props = defineProps({
    drills: { type: Array, required: true },
});

const router = useRouter();

const CATEGORIES = [
    { id: "picking", label: "Picking" },
    { id: "fretting", label: "Fretting hand" },
    { id: "scales", label: "Scales" },
    { id: "chords", label: "Shell chords" },
    { id: "theory", label: "Theory" },
];

const read = (key, fallback) => {
    try {
        return localStorage.getItem(key) ?? fallback;
    } catch {
        return fallback;
    }
};
const write = (key, value) => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // not remembered
    }
};

const open = ref(read("drillDogOpen", "0") === "1");
const category = ref(read("drillDogCategory", ""));
const picking = ref(false);

const toggle = () => {
    open.value = !open.value;
    write("drillDogOpen", open.value ? "1" : "0");
};
const choose = (id) => {
    category.value = category.value === id ? "" : id;
    write("drillDogCategory", category.value);
};

const counts = computed(() => {
    const out = {};
    for (const t of props.drills) {
        out[t.drill.category] = (out[t.drill.category] ?? 0) + 1;
    }
    return out;
});

const groups = computed(() =>
    CATEGORIES.filter((c) => !category.value || c.id === category.value)
        .map((c) => ({ ...c, drills: props.drills.filter((t) => t.drill.category === c.id).sort((a, b) => a.title.localeCompare(b.title)) }))
        .filter((g) => g.drills.length > 0),
);

// Up, down or level, from the last two rounds
const trend = (drill) => {
    const last = drill.history.slice(-2).map((h) => h.verdict);
    if (last.length === 0) {
        return "";
    }
    const score = last.reduce((sum, v) => sum + (v === "progress" ? 1 : v === "drop" ? -1 : 0), 0);
    return score > 0 ? "up" : score < 0 ? "down" : "level";
};

const ago = (iso) => {
    if (!iso) {
        return "new";
    }
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days}d ago`;
};

async function drillMe() {
    picking.value = true;
    try {
        const res = await fetch(`${baseURL}/api/drills/pick`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ category: category.value || undefined, excludeId: read("drillDogLast", "") || undefined }),
        });
        const data = await res.json();
        if (!data.ok) {
            throw new Error(data.msg || "No drill to pick");
        }
        write("drillDogLast", String(data.id));
        router.push(`/tab/${data.id}`);
    } catch (e) {
        notify({ text: e.message, type: "error" });
    } finally {
        picking.value = false;
    }
}
</script>

<template>
    <section v-if="drills.length > 0" class="drill-dog" data-testid="drill-dog">
        <header>
            <button class="fold" :aria-expanded="open" @click="toggle()">
                <span class="caret" :class="{ open }"></span>
                <span class="name">Drill Dog</span>
                <span class="count">{{ drills.length }} drills</span>
            </button>
            <button class="drill-me" :disabled="picking" @click="drillMe()">
                <span class="paw">🐾</span>
                {{ picking ? "Fetching..." : "Drill Me Dog" }}
            </button>
        </header>

        <div v-if="open" class="body">
            <div class="chips">
                <button v-for="c in CATEGORIES" :key="c.id" class="chip" :class="{ on: category === c.id }" @click="choose(c.id)">
                    {{ c.label }} <span class="n">{{ counts[c.id] ?? 0 }}</span>
                </button>
            </div>

            <div v-for="g in groups" :key="g.id" class="group">
                <h3>{{ g.label }}</h3>
                <div class="rows">
                    <router-link v-for="t in g.drills" :key="t.id" :to="`/tab/${t.id}`" class="row">
                        <div class="what">
                            <div class="title">{{ t.title }}</div>
                            <div class="summary">{{ t.drill.summary }}</div>
                        </div>
                        <div class="when">{{ ago(t.drill.lastPlayedAt) }}</div>
                        <div class="bpm" :class="trend(t.drill)">
                            <b>{{ t.drill.bpm }}</b> <small>BPM</small>
                            <span v-if="trend(t.drill)" class="arrow" :title="`Last rounds: ${trend(t.drill)}`"></span>
                        </div>
                    </router-link>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped lang="scss">
$accent: #ff9f43;

.drill-dog {
    margin: 0 0 18px;
    padding: 12px 16px;
    border: 1px solid rgba(255, 159, 67, 0.3);
    border-radius: 14px;
    background: linear-gradient(135deg, rgba(255, 159, 67, 0.08), rgba(255, 159, 67, 0.02));

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }

    .fold {
        display: flex;
        align-items: center;
        gap: 10px;
        border: 0;
        background: none;
        color: inherit;
        cursor: pointer;

        .name {
            font-size: 1.15rem;
            font-weight: 700;
        }

        .count {
            font-size: 0.78rem;
            opacity: 0.6;
        }

        .caret {
            width: 8px;
            height: 8px;
            border-right: 2px solid currentColor;
            border-bottom: 2px solid currentColor;
            transform: rotate(-45deg);
            transition: transform 0.15s;
            opacity: 0.7;

            &.open {
                transform: rotate(45deg);
            }
        }
    }

    .drill-me {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 9px 20px;
        border: 0;
        border-radius: 999px;
        background: linear-gradient(135deg, #ff9f43, #ff6b6b);
        color: #1b1208;
        font-weight: 800;
        letter-spacing: 0.02em;
        box-shadow: 0 4px 16px rgba(255, 130, 70, 0.4);
        cursor: pointer;
        transition: transform 0.1s, box-shadow 0.2s;

        &:hover:not(:disabled) {
            box-shadow: 0 6px 22px rgba(255, 130, 70, 0.55);
            transform: translateY(-1px);
        }

        &:disabled {
            opacity: 0.6;
        }
    }

    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 12px 0 4px;
    }

    .chip {
        padding: 3px 12px;
        border: 1px solid rgba(128, 128, 128, 0.35);
        border-radius: 999px;
        background: none;
        color: inherit;
        font-size: 0.82rem;
        cursor: pointer;

        .n {
            margin-left: 4px;
            opacity: 0.55;
        }

        &.on {
            border-color: $accent;
            background: rgba(255, 159, 67, 0.18);
        }
    }

    .group h3 {
        margin: 14px 0 6px;
        font-size: 0.7rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        opacity: 0.55;
    }

    .rows {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
        gap: 6px 10px;
    }

    .row {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 12px;
        border: 1px solid rgba(128, 128, 128, 0.2);
        border-radius: 10px;
        color: inherit;
        text-decoration: none;
        transition: background-color 0.15s, border-color 0.15s;

        &:hover {
            border-color: rgba(255, 159, 67, 0.55);
            background: rgba(255, 159, 67, 0.08);
        }

        .what {
            flex: 1;
            min-width: 0;
        }

        .title {
            font-weight: 600;
            font-size: 0.92rem;
        }

        .summary {
            overflow: hidden;
            font-size: 0.74rem;
            text-overflow: ellipsis;
            white-space: nowrap;
            opacity: 0.6;
        }

        .when {
            flex: none;
            font-size: 0.72rem;
            opacity: 0.5;
        }

        .bpm {
            flex: none;
            min-width: 74px;
            text-align: right;

            b {
                font-size: 1.1rem;
                font-variant-numeric: tabular-nums;
            }

            small {
                font-size: 0.65rem;
                opacity: 0.55;
            }

            .arrow {
                display: inline-block;
                width: 0;
                height: 0;
                margin-left: 6px;
                border-left: 4px solid transparent;
                border-right: 4px solid transparent;
            }

            &.up .arrow {
                border-bottom: 6px solid #3fb97a;
            }

            &.down .arrow {
                border-top: 6px solid #ff6b6b;
            }

            &.level .arrow {
                width: 8px;
                height: 2px;
                border: 0;
                background: currentColor;
                opacity: 0.5;
            }
        }
    }
}
</style>
