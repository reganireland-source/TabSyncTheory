import * as path from "@std/path";
import { resolveWorkerPython } from "./sync/auto-sync.ts";
import { getTab } from "./tab.ts";
import { getWorkerScriptDir, tabDir } from "./util.ts";

export interface LyricLine {
    /** Seconds on the recording's timeline; null when the lyrics are not synced. */
    t: number | null;
    /** Empty text marks a gap between stanzas. */
    text: string;
}

export interface Lyrics {
    fetchedAt: string;
    query: string;
    synced: boolean;
    /** User nudge in seconds, added to every line time when tracking. */
    offset: number;
    /** "tab" when the line times were worked out from the tab's own vocal notes and the audio's sync */
    source?: "lrc" | "tab";
    /** For source "tab": which recording the times are for */
    timedFor?: string;
    /** For source "tab": the lines as the lyrics site spelt them, kept so re-timing never works from its own output */
    lrc?: LyricLine[];
    /** Empty when no lyrics were found, so we don't search again on every open. */
    lines: LyricLine[];
}

const LRC_TIME = /\[(\d+):(\d+(?:[.:]\d+)?)\]/g;
// Credit lines some providers put at the top, e.g. "作词 : Jeff Buckley".
// \b only works for the Latin words: it never matches next to CJK characters.
const CREDIT_LINE = /^(?:作词|作曲|词|曲|编曲|制作人?|(?:lyrics?|music|composer|written|words|produced|arranged)\b)\s*(?:by)?\s*[:：]/i;

function lyricsPath(id: string): string {
    return path.join(tabDir, id, "lyrics.json");
}

function cleanText(text: string): string {
    return text.replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

/** Drop leading/trailing/repeated stanza gaps. */
function tidy(lines: LyricLine[]): LyricLine[] {
    const out: LyricLine[] = [];
    for (const line of lines) {
        if (line.text === "" && (out.length === 0 || out[out.length - 1].text === "")) {
            continue;
        }
        out.push(line);
    }
    while (out.length > 0 && out[out.length - 1].text === "") {
        out.pop();
    }
    return out;
}

export function parseLrc(lrc: string): LyricLine[] {
    const lines: LyricLine[] = [];
    for (const raw of lrc.split(/\r?\n/)) {
        const stamps = [...raw.matchAll(LRC_TIME)];
        if (stamps.length === 0) {
            continue; // [ar:], [ti:] and other metadata tags
        }
        const text = cleanText(raw.replace(LRC_TIME, ""));
        if (CREDIT_LINE.test(text)) {
            continue;
        }
        // One lyric line may repeat at several times, e.g. a chorus.
        for (const s of stamps) {
            const t = parseInt(s[1]) * 60 + parseFloat(s[2].replace(":", "."));
            lines.push({ t, text });
        }
    }
    lines.sort((a, b) => a.t! - b.t!);
    return tidy(lines);
}

export function parsePlain(text: string): LyricLine[] {
    return tidy(text.split(/\r?\n/).map((l) => ({ t: null, text: cleanText(l) })));
}

export async function getLyrics(id: string): Promise<Lyrics | null> {
    try {
        return JSON.parse(await Deno.readTextFile(lyricsPath(id))) as Lyrics;
    } catch {
        return null;
    }
}

export async function saveLyrics(id: string, lyrics: Lyrics): Promise<void> {
    await Deno.writeTextFile(lyricsPath(id), JSON.stringify(lyrics, null, 2));
}

async function runFetch(query: string): Promise<{ synced: boolean; text: string | null }> {
    const helper = path.join(await getWorkerScriptDir(), "fetch_lyrics.py");
    const python = await resolveWorkerPython();
    const { code, stdout, stderr } = await new Deno.Command(python, {
        args: [helper, query],
        stdout: "piped",
        stderr: "piped",
    }).output();
    if (code !== 0) {
        throw new Error(`Lyrics fetch failed: ${new TextDecoder().decode(stderr).trim() || "unknown error"}`);
    }
    // Tolerate stray log lines before the JSON.
    const out = new TextDecoder().decode(stdout).trim().split("\n").reverse().find((l) => l.startsWith("{"));
    if (!out) {
        throw new Error("Lyrics fetch returned no result");
    }
    return JSON.parse(out);
}

const inFlight = new Map<string, Promise<Lyrics>>();

/**
 * Look up lyrics for a tab by "artist title" and store them next to the tab.
 * Concurrent calls for the same tab share one lookup. A search that finds
 * nothing is stored too (empty `lines`), so opening the tab doesn't re-search.
 * A refetch keeps the user's offset.
 */
export function fetchLyrics(id: string): Promise<Lyrics> {
    const existing = inFlight.get(id);
    if (existing) {
        return existing;
    }
    const job = (async () => {
        const tab = await getTab(id);
        const query = `${tab.artist} ${tab.title}`.trim();
        const previous = await getLyrics(id);
        const found = await runFetch(query);
        const lines = found.text ? (found.synced ? parseLrc(found.text) : parsePlain(found.text)) : [];
        const lyrics: Lyrics = {
            fetchedAt: new Date().toISOString(),
            query,
            synced: found.synced && lines.length > 0,
            offset: previous?.offset ?? 0,
            lines,
        };
        await saveLyrics(id, lyrics);
        return lyrics;
    })().finally(() => inFlight.delete(id));
    inFlight.set(id, job);
    return job;
}
