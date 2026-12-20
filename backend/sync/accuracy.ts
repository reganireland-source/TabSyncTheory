import * as path from "@std/path";
import { getTab, getTabFilePath, updateAudio } from "../tab.ts";
import { extractTimeline } from "../songsterr/timeline.ts";
import { getWorkerScriptDir, tabDir } from "../util.ts";
import { resolveWorkerPython } from "./auto-sync.ts";

/**
 * Sync accuracy: check how well a saved sync sits on its recording, bar by bar, and propose a tighter one.
 * The measuring is in sync/worker/accuracy.py; this runs it on a tab's own timeline and saved sync points.
 */

/** What the settings screen may change. Mirrors PARAMS in accuracy.py. */
export interface AccuracyParams {
    tolerance?: number;
    window?: number;
    maxshift?: number;
    smooth?: number;
    step?: number;
    holdout?: number;
}

const LIMITS: Record<keyof AccuracyParams, [number, number]> = {
    tolerance: [5, 100],
    window: [1, 16],
    maxshift: [50, 2000],
    smooth: [0, 1],
    step: [2, 50],
    holdout: [0, 1],
};

export function cleanParams(raw: Record<string, unknown>): AccuracyParams {
    const out: AccuracyParams = {};
    for (const [key, [lo, hi]] of Object.entries(LIMITS)) {
        const value = Number(raw[key]);
        if (raw[key] !== undefined && raw[key] !== "" && Number.isFinite(value)) {
            out[key as keyof AccuracyParams] = Math.min(hi, Math.max(lo, value));
        }
    }
    return out;
}

/** The saved sync as accuracy.py reads it: bar points, or one offset. */
function savedSync(audio: { syncMethod: string; simpleSync: number; advancedSync: string }) {
    if (audio.syncMethod !== "advanced") {
        return { simple: audio.simpleSync };
    }
    return audio.advancedSync.split("\n").map((line) => line.trim()).filter(Boolean).flatMap((line) => {
        const [, bar, occurrence, ms] = line.split(/\s+/);
        return Number.isFinite(Number(bar)) && Number.isFinite(Number(ms)) ? [{ bar: Number(bar), occurrence: Number(occurrence) || 0, ms: Number(ms) }] : [];
    });
}

async function run(tabId: string, filename: string, mode: "report" | "refine", params: AccuracyParams) {
    const tab = await getTab(tabId);
    const config = JSON.parse(await Deno.readTextFile(path.join(tabDir, tabId, "config.json")));
    const entry = config.audio?.find((a: { filename: string }) => a.filename === filename);
    if (!entry) {
        throw new Error("Audio file not found");
    }

    const timeline = extractTimeline(await Deno.readFile(getTabFilePath(tab)));
    const tmpTimeline = await Deno.makeTempFile({ suffix: ".json" });
    const tmpSync = await Deno.makeTempFile({ suffix: ".json" });
    try {
        await Deno.writeTextFile(tmpTimeline, JSON.stringify(timeline));
        await Deno.writeTextFile(tmpSync, JSON.stringify(savedSync(entry)));
        const drums = path.join(tabDir, tabId, `${path.parse(filename).name}_drums.ogg`);
        const hasDrums = await Deno.stat(drums).then(() => true, () => false);
        const args = [
            path.join(await getWorkerScriptDir(), "accuracy.py"),
            mode,
            tmpTimeline,
            path.join(tabDir, tabId, filename),
            tmpSync,
            hasDrums ? drums : "-",
            ...Object.entries(params).map(([key, value]) => `${key}=${value}`),
        ];
        const { code, stdout, stderr } = await new Deno.Command(await resolveWorkerPython(), { args, stdout: "piped", stderr: "piped" }).output();
        if (code !== 0) {
            throw new Error(`sync accuracy worker failed (${code}): ${new TextDecoder().decode(stderr).trim()}`);
        }
        return { tab, entry, result: JSON.parse(new TextDecoder().decode(stdout)) };
    } finally {
        await Deno.remove(tmpTimeline).catch(() => {});
        await Deno.remove(tmpSync).catch(() => {});
    }
}

/** How the saved sync sits on the recording: bias, spread, drift, and a plain-words verdict. */
export async function syncAccuracyReport(tabId: string, filename: string, params: AccuracyParams = {}) {
    const { result } = await run(tabId, filename, "report", params);
    return result;
}

/**
 * Propose a refined sync, judged on onsets it was not fitted on. With `apply`, save it as this audio's sync;
 * it is never applied unasked, because on a recording with weak percussion it can lock to the wrong beat.
 */
export async function refineSync(tabId: string, filename: string, params: AccuracyParams = {}, apply = false) {
    const { tab, result } = await run(tabId, filename, "refine", params);
    if (apply) {
        const points: { bar: number; ms: number }[] = result.syncPoints;
        await updateAudio(tab, filename, {
            syncMethod: "advanced",
            simpleSync: 0,
            advancedSync: points.map((p) => `\\sync ${p.bar} 0 ${p.ms}`).join("\n"),
        });
    }
    return { ...result, applied: apply };
}
