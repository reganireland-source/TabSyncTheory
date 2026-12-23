/**
 * Drill Dog: seeding the catalogue as tabs, picking the next drill, and recording how a round went.
 * See docs/DRILL_DOG.md.
 */
import * as alphaTab from "../songsterr/alphatab.ts";
import { DrillCategory, DrillSchema, DrillVerdict, TabInfo } from "../zod.ts";
import { createTab, getAllTabs, getTabFilePath, updateConfigJSON } from "../tab.ts";
import { DRILLS, DrillDef } from "./catalogue.ts";

export const BPM_STEP = 3;
const MIN_BPM = 20;
const MAX_BPM = 300;
const HISTORY_LIMIT = 50;

export const CATEGORY_LABEL: Record<DrillCategory, string> = {
    picking: "Picking",
    fretting: "Fretting hand",
    scales: "Scales",
    chords: "Shell chords & changes",
    theory: "Theory",
};

/** A Guitar Pro file for a drill, built from its alphaTex */
export function buildDrillFile(def: DrillDef): Uint8Array {
    const settings = new alphaTab.Settings();
    const importer = new alphaTab.importer.AlphaTexImporter();
    importer.initFromString(def.tex, settings);
    const score = importer.readScore();
    score.finish(settings);
    return new alphaTab.exporter.Gp7Exporter().export(score, settings);
}

const texHash = async (tex: string): Promise<string> => {
    const bytes = new TextEncoder().encode(tex);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);
};

/**
 * Add any catalogue drills that are not tabs yet, and rebuild the ones whose notes have changed since they were made.
 * The BPM a drill has reached, and its history, are never touched.
 */
export async function seedDrills(): Promise<string[]> {
    const existing = new Map((await getAllTabs()).filter((t) => t.drill).map((t) => [t.drill!.slug, t]));
    const changed: string[] = [];
    for (const def of DRILLS) {
        const hash = await texHash(def.tex);
        const tab = existing.get(def.slug);
        if (!tab) {
            const id = await createTab(buildDrillFile(def), "gp", def.title, CATEGORY_LABEL[def.category], `${def.slug}.alphatex`);
            await updateConfigJSON(id, async (config) => {
                config.tab.drill = DrillSchema.parse({
                    slug: def.slug,
                    category: def.category,
                    summary: def.summary,
                    how: def.how,
                    startBpm: def.startBpm,
                    bpm: def.startBpm,
                    loops: def.loops,
                    texHash: hash,
                });
            });
            changed.push(def.slug);
        } else if (tab.drill!.texHash !== hash) {
            await Deno.writeFile(getTabFilePath(tab), buildDrillFile(def));
            await updateConfigJSON(tab.id, async (config) => {
                const drill = config.tab.drill!;
                drill.texHash = hash;
                drill.summary = def.summary;
                drill.how = def.how;
                drill.startBpm = def.startBpm;
                drill.loops = def.loops;
            });
            changed.push(def.slug);
        }
    }
    return changed;
}

export async function listDrills(): Promise<TabInfo[]> {
    return (await getAllTabs()).filter((t) => t.drill);
}

const DAY = 24 * 60 * 60 * 1000;

/** How likely a drill is to be picked: stale and struggling ones more so (see docs/DRILL_DOG.md) */
export function pickWeight(t: TabInfo, now = Date.now()): number {
    const drill = t.drill!;
    if (!drill.lastPlayedAt) {
        return 1 + 3;
    }
    const days = Math.min(14, (now - new Date(drill.lastPlayedAt).getTime()) / DAY);
    return 1 + 0.3 * Math.max(0, days) + (drill.lastVerdict === "drop" ? 2 : 0);
}

/** A random drill, favouring stale and weak ones; never `excludeId`; optionally within one category */
export async function pickDrill(category?: DrillCategory, excludeId?: string, random: () => number = Math.random): Promise<TabInfo | null> {
    let pool = (await listDrills()).filter((t) => !category || t.drill!.category === category);
    if (pool.length > 1 && excludeId) {
        pool = pool.filter((t) => t.id !== excludeId);
    }
    if (pool.length === 0) {
        return null;
    }
    const weights = pool.map((t) => pickWeight(t));
    let roll = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) {
        roll -= weights[i];
        if (roll <= 0) {
            return pool[i];
        }
    }
    return pool[pool.length - 1];
}

/** The BPM after a round played at `bpm` and judged `verdict` */
export function nextBpm(bpm: number, verdict: DrillVerdict): number {
    const next = verdict === "drop" ? bpm - BPM_STEP : verdict === "progress" ? bpm + BPM_STEP : bpm;
    return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(next)));
}

/** Store a round: the BPM played, how it felt, and the BPM to start from next time */
export async function recordResult(id: string, bpm: number, verdict: DrillVerdict): Promise<number> {
    let next = bpm;
    await updateConfigJSON(id, async (config) => {
        const drill = config.tab.drill;
        if (!drill) {
            throw new Error("This tab is not a drill");
        }
        next = nextBpm(bpm, verdict);
        const at = new Date().toISOString();
        drill.bpm = next;
        drill.plays += 1;
        drill.lastPlayedAt = at;
        drill.lastVerdict = verdict;
        drill.history = [...drill.history, { at, bpm, verdict }].slice(-HISTORY_LIMIT);
    });
    return next;
}
