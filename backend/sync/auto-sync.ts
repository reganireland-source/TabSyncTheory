import * as path from "@std/path";
import { getConfigJSON, getTab, getTabFilePath, updateAudio } from "../tab.ts";
import { dataDir, getSourceDir, getWorkerScriptDir, tabDir } from "../util.ts";
import { extractTimeline } from "../songsterr/timeline.ts";
import { resolvePython } from "../tools.ts";
import { SyncAccuracySchema } from "../zod.ts";
import { accuracyOf, bestCandidate, syncCandidates } from "./candidates.ts";
import { retimeLyrics } from "../lyrics-from-tab.ts";

interface SyncPointResult {
    bar: number;
    ms: number;
}

export interface AutoSyncResult {
    syncMethod: "simple" | "advanced";
    simpleSync: number;
    tabBpm: number;
    audioBpm: number;
    scale: number;
    offsetMs: number;
    syncPoints: SyncPointResult[];
    advancedSync: string;
    hasRepeats: boolean;
    confidenceZ: number;
    confidenceLevel: string;
    simpleConfidenceZ: number;
    advancedConfidenceZ: number;
    /** Which candidate auto mode saved ("warp", "engine-simple"...) */
    chosen?: string;
    /** False when nothing was saved because a different sync was saved while this was being measured */
    saved?: boolean;
}

/** The sync saved for a recording right now, as one comparable string */
async function savedSync(tabId: string, filename: string): Promise<string> {
    const audio = (await getConfigJSON(tabId, true))?.audio.find((a) => a.filename === filename);
    return JSON.stringify([audio?.syncMethod, audio?.simpleSync, audio?.advancedSync]);
}

async function workerScriptPath(): Promise<string> {
    return path.join(await getWorkerScriptDir(), "analyze.py");
}

/**
 * Prefer the isolated worker virtualenv, but fall back to a system Python so the
 * app still runs if the venv has not been created (the worker deps must then be
 * installed in that interpreter).
 */
export async function resolveWorkerPython(): Promise<string> {
    const ext = Deno.build.os === "windows" ? "Scripts/python.exe" : "bin/python";
    const candidates: string[] = [];
    if (Deno.build.standalone) {
        // A venv shipped next to the .exe (real files on disk).
        candidates.push(path.join(path.dirname(Deno.execPath()), "sync", "worker", ".venv", ext));
        candidates.push(path.join(dataDir, "worker", ".venv", ext));
    }
    candidates.push(path.join(getSourceDir(), "sync", "worker", ".venv", ext));
    for (const candidate of candidates) {
        try {
            await Deno.stat(candidate);
            return candidate;
        } catch {
            // keep looking
        }
    }
    return await resolvePython();
}

function toAdvancedSync(syncPoints: SyncPointResult[]): string {
    return syncPoints.map((p) => `\\sync ${p.bar} 0 ${p.ms}`).join("\n");
}

/**
 * Automatically compute sync points that lock a tab's audio backing track to
 * the tab timeline, and persist them as `advancedSync` on the audio entry.
 */
export async function autoSyncAudio(
    tabId: string,
    filename: string,
    method: "auto" | "simple" | "advanced" = "auto",
): Promise<AutoSyncResult> {
    // Measuring takes about a minute. If someone saves a sync meanwhile, theirs is newer than anything found here, so
    // the result is returned but not saved over it.
    const before = await savedSync(tabId, filename);

    // "auto" tries every method, measures each the same way, and saves the best one; the others run one engine mode
    if (method === "auto") {
        const report = await syncCandidates(tabId, filename);
        const chosen = bestCandidate(report);
        const tab = await getTab(tabId);
        const saved = (await savedSync(tabId, filename)) === before;
        if (saved) {
            await updateAudio(tab, filename, {
                syncMethod: chosen.syncMethod,
                simpleSync: chosen.simpleSync,
                advancedSync: chosen.advancedSync,
                syncAccuracy: accuracyOf(chosen, report.judgedOn),
            });
            await retimeLyrics(tabId, filename);
        }
        const points = chosen.advancedSync.split("\n").filter(Boolean).map((l) => {
            const [, bar, , ms] = l.split(/\s+/);
            return { bar: Number(bar), ms: Number(ms) };
        });
        return {
            syncMethod: chosen.syncMethod,
            simpleSync: chosen.simpleSync,
            tabBpm: report.tabBpm,
            audioBpm: 0,
            scale: chosen.detail?.scale ?? 1,
            offsetMs: chosen.detail?.offsetMs ?? chosen.simpleSync,
            syncPoints: points,
            advancedSync: chosen.advancedSync,
            hasRepeats: report.hasRepeats,
            confidenceZ: chosen.z,
            confidenceLevel: chosen.metrics.level,
            simpleConfidenceZ: report.candidates.find((c) => c.id === "engine-simple")?.z ?? 0,
            advancedConfidenceZ: report.candidates.find((c) => c.id === "warp")?.z ?? 0,
            chosen: chosen.id,
            saved,
        };
    }

    const tab = await getTab(tabId);

    const tabPath = getTabFilePath(tab);
    const tabBytes = await Deno.readFile(tabPath);
    const timeline = extractTimeline(tabBytes);

    const audioPath = path.join(tabDir, tabId, filename);
    try {
        await Deno.stat(audioPath);
    } catch {
        throw new Error("Audio file not found");
    }

    const tmpTimeline = await Deno.makeTempFile({ suffix: ".json" });
    await Deno.writeTextFile(tmpTimeline, JSON.stringify(timeline));

    // Prefer an isolated drums stem (produced by the app's Demucs separator) for
    // onset/beat detection when it exists.
    const drumsStemPath = path.join(
        tabDir,
        tabId,
        `${path.parse(filename).name}_drums.ogg`,
    );
    let drumsArg: string | null = null;
    try {
        await Deno.stat(drumsStemPath);
        drumsArg = drumsStemPath;
    } catch {
        // No drums stem yet - use the full mix.
    }

    const workerArgs = [await workerScriptPath(), tmpTimeline, audioPath, drumsArg ?? "-", method];

    let result: {
        syncMethod?: string;
        simpleSync?: number;
        tabBpm: number;
        audioBpm: number;
        scale: number;
        offsetMs: number;
        syncPoints: SyncPointResult[];
        confidenceZ?: number;
        confidenceLevel?: string;
        simpleConfidenceZ?: number;
        advancedConfidenceZ?: number;
    };
    try {
        const python = await resolveWorkerPython();
        const command = new Deno.Command(python, {
            args: workerArgs,
            stdout: "piped",
            stderr: "piped",
        });
        const { code, stdout, stderr } = await command.output();
        const stdoutText = new TextDecoder().decode(stdout);
        const stderrText = new TextDecoder().decode(stderr);

        if (code !== 0) {
            if (/ModuleNotFoundError|No module named/i.test(stderrText)) {
                throw new Error(
                    "The sync engine's Python dependencies are missing. Install them with:\n" +
                        `  "${python}" -m pip install -r sync/worker/requirements.txt`,
                );
            }
            throw new Error(
                `auto-sync worker failed (${code}): ${stderrText.trim() || stdoutText.trim()}`,
            );
        }

        result = JSON.parse(stdoutText);
    } finally {
        await Deno.remove(tmpTimeline).catch(() => {});
    }

    // Prefer the simple (offset-only) sync unless the worker found the drums
    // need a tempo-scale correction (advanced).
    const useSimple = result.syncMethod === "simple" && typeof result.simpleSync === "number";
    const advancedSync = useSimple ? "" : toAdvancedSync(result.syncPoints);

    // Remember how sure the engine was, so it can be shown beside the audio later. Anything but a known level is
    // left out rather than guessed.
    const syncAccuracy = SyncAccuracySchema.safeParse({ level: result.confidenceLevel, z: result.confidenceZ }).data;

    const saved = (await savedSync(tabId, filename)) === before;
    if (saved) {
        await updateAudio(tab, filename, {
            syncMethod: useSimple ? "simple" : "advanced",
            simpleSync: useSimple ? result.simpleSync! : 0,
            advancedSync,
            syncAccuracy,
        });
    }

    return {
        syncMethod: useSimple ? "simple" : "advanced",
        simpleSync: useSimple ? result.simpleSync! : 0,
        tabBpm: result.tabBpm,
        audioBpm: result.audioBpm,
        scale: result.scale,
        offsetMs: result.offsetMs,
        syncPoints: result.syncPoints,
        advancedSync,
        hasRepeats: timeline.hasRepeats,
        confidenceZ: result.confidenceZ ?? 0,
        confidenceLevel: result.confidenceLevel ?? "unknown",
        simpleConfidenceZ: result.simpleConfidenceZ ?? 0,
        advancedConfidenceZ: result.advancedConfidenceZ ?? 0,
        saved,
    };
}
