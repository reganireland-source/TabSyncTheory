import * as path from "@std/path";
import { getTab, getTabFilePath } from "../tab.ts";
import { getWorkerScriptDir, tabDir } from "../util.ts";
import { extractTimeline } from "../songsterr/timeline.ts";
import { resolveWorkerPython } from "./auto-sync.ts";
import type { SyncAccuracy } from "../zod.ts";

/**
 * Every way to sync one recording, measured the same way, so a person (or auto-sync) can choose.
 * The work is in sync/worker/candidates.py; this runs it on a tab's own timeline.
 */

export type CandidateId = "none" | "engine-simple" | "engine-advanced" | "warp" | "drums";

export interface Candidate {
    id: CandidateId;
    syncMethod: "simple" | "advanced";
    simpleSync: number;
    advancedSync: string;
    recommended: boolean;
    engineZ?: number;
    detail?: { offsetMs?: number; scale?: number; chromaZ?: number; peakZ?: number; biggestNudgeMs?: number; snareHits?: number; kickHits?: number };
    metrics: { hitRate: number; chance: number; driftMs: number; spreadMs: number; biasMs: number; barsPastEnd: number; level: "good" | "fair" | "poor" };
    /** The standard score of the lining up against chance, over the onsets judged: what the badge reports */
    z: number;
}

export interface CandidateReport {
    candidates: Candidate[];
    durationSeconds: number;
    onsetsJudged: number;
    /** What every method was judged on: the tab's snare and kick hits when it has a drum track, else all its onsets */
    judgedOn: "drums" | "onsets";
    tabBpm: number;
    hasRepeats: boolean;
}

export async function syncCandidates(tabId: string, filename: string): Promise<CandidateReport> {
    const tab = await getTab(tabId);
    const timeline = extractTimeline(await Deno.readFile(getTabFilePath(tab)));
    const audioPath = path.join(tabDir, tabId, filename);
    await Deno.stat(audioPath).catch(() => {
        throw new Error("Audio file not found");
    });

    const tmpTimeline = await Deno.makeTempFile({ suffix: ".json" });
    try {
        await Deno.writeTextFile(tmpTimeline, JSON.stringify(timeline));
        const drums = path.join(tabDir, tabId, `${path.parse(filename).name}_drums.ogg`);
        const hasDrums = await Deno.stat(drums).then(() => true, () => false);
        const args = [path.join(await getWorkerScriptDir(), "candidates.py"), tmpTimeline, audioPath, hasDrums ? drums : "-"];
        const { code, stdout, stderr } = await new Deno.Command(await resolveWorkerPython(), { args, stdout: "piped", stderr: "piped" }).output();
        if (code !== 0) {
            const text = new TextDecoder().decode(stderr);
            if (/ModuleNotFoundError|No module named/i.test(text)) {
                throw new Error("The sync engine's Python dependencies are missing. Run `deno task setup-sync`.");
            }
            throw new Error(`sync candidates failed (${code}): ${text.trim().split("\n").slice(-3).join(" ")}`);
        }
        const raw = JSON.parse(new TextDecoder().decode(stdout)) as Omit<CandidateReport, "tabBpm" | "hasRepeats" | "candidates"> & { candidates: Omit<Candidate, "z">[] };
        const n = Math.max(1, raw.onsetsJudged);
        const candidates = raw.candidates.map((c) => {
            const p = Math.min(0.95, Math.max(0.02, c.metrics.chance));
            return { ...c, z: Math.round(((c.metrics.hitRate - p) / Math.sqrt((p * (1 - p)) / n)) * 10) / 10 };
        });
        return { ...raw, candidates, tabBpm: timeline.bpm, hasRepeats: timeline.hasRepeats };
    } finally {
        await Deno.remove(tmpTimeline).catch(() => {});
    }
}

/** What to record beside a saved sync so the badge can say how it was measured. */
export function accuracyOf(c: Candidate, judgedOn: "drums" | "onsets" = "onsets"): SyncAccuracy {
    return { level: c.metrics.level, z: c.z, method: c.id, hitRate: c.metrics.hitRate, chance: c.metrics.chance, driftMs: c.metrics.driftMs, basis: judgedOn };
}

/** The candidate auto-sync should save: the recommended one, else the best lift over chance (never "none"). */
export function bestCandidate(report: CandidateReport): Candidate {
    const real = report.candidates.filter((c) => c.id !== "none");
    return real.find((c) => c.recommended) ?? real.sort((a, b) => (b.metrics.hitRate - b.metrics.chance) - (a.metrics.hitRate - a.metrics.chance))[0];
}
