import * as path from "@std/path";
import * as alphaTab from "./songsterr/alphatab.ts";
import { fetchTabLyricsText } from "./songsterr/import-tab.ts";
import { extractTimeline } from "./songsterr/timeline.ts";
import { getTab, getTabFilePath } from "./tab.ts";
import { tabDir } from "./util.ts";
import { getLyrics, type LyricLine, type Lyrics, saveLyrics } from "./lyrics.ts";

/**
 * Lyric times from the tab itself. Songsterr keeps lyrics as one syllable per sung note, so each line's start is the
 * tab time of its first sung note, carried onto the recording through the recording's own sync. It does not depend on
 * which version of the song a lyrics site timed its lines for, so it is right for whichever recording is used.
 */

// Letters only, and a held note's repeated letters ("Hi-i-igh", "An-n-gie") counted once, so lines compare across sources
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/(.)\1+/g, "$1");

/** Syllables in a line of tab lyrics: words by spaces, syllables by "-". */
const syllablesOf = (line: string) => line.split(/\s+/).filter(Boolean).flatMap((w) => w.split("-")).filter(Boolean);

/**
 * A word from its syllables. A note held on a syllable is written as an extra syllable repeating its last letter
 * ("An-n-gie"), which would otherwise be spelt out.
 */
function wordOf(word: string): string {
    let out = "";
    for (const syllable of word.split("-").filter(Boolean)) {
        const held = out !== "" && /^(.)\1*$/u.test(syllable.toLowerCase()) && syllable.toLowerCase().startsWith(out.slice(-1).toLowerCase());
        if (!held) {
            out += syllable;
        }
    }
    return out;
}

async function lyricsText(tabId: string): Promise<string> {
    const cache = path.join(tabDir, tabId, "tab-lyrics.txt");
    try {
        return await Deno.readTextFile(cache);
    } catch {
        // not fetched yet
    }
    const tab = await getTab(tabId);
    if (!tab.songsterr?.url) {
        throw new Error("Only tabs imported from Songsterr carry lyrics.");
    }
    const text = await fetchTabLyricsText({ songId: tab.songsterr.songId, revisionId: tab.songsterr.revisionId, url: tab.songsterr.url });
    if (!text) {
        throw new Error("This tab has no lyrics on its vocal part.");
    }
    await Deno.writeTextFile(cache, text);
    return text;
}

interface SyncShape {
    syncMethod: string;
    simpleSync: number;
    advancedSync: string;
}

/** Where each bar starts in the recording, in ms, the way alphaTab applies the saved sync. */
function barStarts(sync: SyncShape, tabBars: { startMs: number }[]): number[] {
    if (sync.syncMethod !== "advanced") {
        return tabBars.map((b) => b.startMs + sync.simpleSync);
    }
    const points = sync.advancedSync.split("\n").flatMap((line) => {
        const [, bar, , ms] = line.trim().split(/\s+/);
        return Number.isFinite(Number(bar)) && Number.isFinite(Number(ms)) && bar !== undefined ? [{ bar: Number(bar), ms: Number(ms) }] : [];
    }).sort((a, b) => a.bar - b.bar);
    if (points.length === 0) {
        return tabBars.map((b) => b.startMs);
    }
    return tabBars.map((b, i) => {
        const after = points.findIndex((p) => p.bar >= i);
        if (after === 0) {
            return points[0].ms - (tabBars[points[0].bar].startMs - b.startMs);
        }
        if (after < 0) {
            const last = points[points.length - 1];
            return last.ms + (b.startMs - tabBars[last.bar].startMs);
        }
        const hi = points[after];
        if (hi.bar === i) {
            return hi.ms;
        }
        const lo = points[after - 1];
        return lo.ms + ((i - lo.bar) / (hi.bar - lo.bar)) * (hi.ms - lo.ms);
    });
}

export interface TabTiming {
    lyrics: Lyrics;
    syllables: number;
    firstSungSeconds: number;
}

export async function timeLyricsFromTab(tabId: string, filename: string): Promise<TabTiming> {
    const tab = await getTab(tabId);
    const config = JSON.parse(await Deno.readTextFile(path.join(tabDir, tabId, "config.json")));
    const audio = config.audio?.find((a: { filename: string }) => a.filename === filename) as SyncShape | undefined;
    if (!audio) {
        throw new Error("Audio file not found");
    }

    const text = await lyricsText(tabId);
    const lines = text.split("\n").map((l) => l.trim());
    const counts = lines.map((l) => syllablesOf(l).length);
    const total = counts.reduce((a, b) => a + b, 0);

    const bytes = await Deno.readFile(getTabFilePath(tab));
    const timeline = extractTimeline(bytes);
    const settings = new alphaTab.Settings();
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
    score.finish(settings);

    // The vocal part is the track whose sung notes (not rests, not the tail of a tie) number exactly the syllables
    const sungBeats = (track: alphaTab.model.Track) => {
        const out: { bar: number; frac: number }[] = [];
        for (const bar of track.staves[0].bars) {
            const duration = bar.masterBar.calculateDuration();
            for (const voice of bar.voices) {
                for (const beat of voice.beats) {
                    if (beat.isRest || beat.notes.length === 0 || beat.notes.every((n) => n.isTieDestination)) {
                        continue;
                    }
                    out.push({ bar: bar.index, frac: beat.playbackStart / duration });
                }
            }
        }
        return out;
    };
    const candidates = score.tracks.filter((t) => /vocal|voice|sing/i.test(t.name));
    const sung = candidates.map(sungBeats).find((b) => b.length === total);
    if (!sung) {
        const have = candidates.map((t) => sungBeats(t).length).join(", ") || "none";
        throw new Error(`The tab's vocal notes (${have}) do not match its ${total} lyric syllables, so the lines cannot be timed from it.`);
    }

    const starts = barStarts(audio, timeline.bars);
    const timeOf = (beat: { bar: number; frac: number }) => {
        const a = starts[beat.bar];
        const b = beat.bar + 1 < starts.length ? starts[beat.bar + 1] : a + (timeline.bars[beat.bar].endMs - timeline.bars[beat.bar].startMs);
        return (a + beat.frac * (b - a)) / 1000;
    };

    // Words as a lyrics site spells them (real hyphens, caps) where its lines match the tab's, else the tab's own
    const previous = await getLyrics(tabId);
    const siteLines = previous?.source === "tab" ? (previous.lrc ?? []) : (previous?.lines ?? []);
    const known = siteLines.filter((l) => l.text !== "");
    let cursor = 0;
    const out: LyricLine[] = [];
    let used = 0;
    for (let i = 0; i < lines.length; i++) {
        if (counts[i] === 0) {
            if (out.length > 0 && out[out.length - 1].text !== "") {
                out.push({ t: out[out.length - 1].t, text: "" });
            }
            continue;
        }
        const tabText = lines[i].split(/\s+/).filter(Boolean).map(wordOf).join(" ");
        const match = known.findIndex((k, idx) => idx >= cursor && letters(k.text) === letters(tabText));
        let text = tabText;
        if (match >= 0) {
            text = known[match].text;
            cursor = match + 1;
        }
        out.push({ t: Math.round(timeOf(sung[used]) * 100) / 100, text });
        used += counts[i];
    }
    while (out.length > 0 && out[out.length - 1].text === "") {
        out.pop();
    }

    const lyrics: Lyrics = {
        fetchedAt: new Date().toISOString(),
        query: previous?.query ?? `${tab.artist} ${tab.title}`.trim(),
        synced: true,
        offset: 0,
        source: "tab",
        timedFor: filename,
        lrc: siteLines,
        lines: out,
    };
    await saveLyrics(tabId, lyrics);
    return { lyrics, syllables: total, firstSungSeconds: out.find((l) => l.text !== "")?.t ?? 0 };
}

/** After a sync is saved: time the lyrics from the tab for it, quietly. Tabs with no lyrics of their own keep what they had. */
export async function retimeLyrics(tabId: string, filename: string): Promise<void> {
    try {
        await timeLyricsFromTab(tabId, filename);
    } catch (e) {
        console.log(`[lyrics] not timed from the tab (${(e as Error).message})`);
    }
}
