/**
 * Songsterr reference-timing access.
 *
 * Songsterr publishes, for each song revision, a set of `video-points`: one
 * timestamp (in seconds) per *performed* measure, marking where that measure
 * begins in a specific YouTube video. This is the exact data the Songsterr
 * player itself uses to keep a tab in time with the recording, so aligning to
 * those videos needs no signal processing at all.
 *
 * This module fetches that data and turns it into our sync-point format.
 */

import type { TimelinePerformedBar } from "./timeline.ts";
import * as path from "@std/path";
import { dataDir } from "../util.ts";
import { getSongsterrCookie } from "./cookie.ts";

const SONGSTERR_API_BASE = "https://www.songsterr.com";
const DEFAULT_TIMEOUT_MS = 15000;

const API_HEADERS: Record<string, string> = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.songsterr.com/a/wsa/recent",
    "Origin": "https://www.songsterr.com",
};

export interface SongsterrMeta {
    songId: number;
    revisionId: number;
    artist: string;
    title: string;
    image?: string;
    tracks: { name?: string; instrument?: string }[];
}

export interface SongsterrVideoPointEntry {
    id?: number;
    revisionId?: number;
    videoId: string;
    feature: string | null;
    status?: string;
    countries?: string[] | null;
    /** Per performed-measure timestamps, in seconds. */
    points: number[];
}

export interface SongsterrAudioSource {
    videoId: string;
    feature: string | null;
    label: string;
    pointCount: number;
    /** The YouTube video's title and channel, when YouTube answered (they are what tells the recordings apart) */
    title?: string;
    author?: string;
    /** True when the point count lines up with this tab's bars. */
    matchesTab: boolean;
    status: string;
}

/**
 * Extract a numeric Songsterr song id from a URL, a `-s123` slug, or a bare id.
 */
export function parseSongsterrSongId(input: string | number | undefined | null): number | null {
    if (typeof input === "number" && Number.isFinite(input)) {
        return input;
    }
    if (typeof input !== "string") {
        return null;
    }
    const trimmed = input.trim();
    const slugMatch = /-s(\d+)(?:[/?#]|$)/.exec(trimmed);
    if (slugMatch) {
        return Number(slugMatch[1]);
    }
    if (/^\d+$/.test(trimmed)) {
        return Number(trimmed);
    }
    return null;
}

/**
 * Best-effort recovery of the source Songsterr song id from an imported tab's
 * `originalFilename`, which the importer builds as `<title>-<songId>.gp`.
 */
export function songIdFromOriginalFilename(originalFilename: string | undefined): number | null {
    if (!originalFilename) {
        return null;
    }
    const m = /-(\d{3,})\.gp$/i.exec(originalFilename);
    return m ? Number(m[1]) : null;
}

/**
 * Songsterr's reCAPTCHA gate (HTTP 429 + `X-Gate: challenge`) can be passed by
 * sending the browser's songsterr.com cookie header (from Settings/SONGSTERR_COOKIE).
 */
function songsterrApiHeaders(): Record<string, string> {
    const cookie = getSongsterrCookie();
    return cookie ? { ...API_HEADERS, "Cookie": cookie } : API_HEADERS;
}

// After Songsterr responds with a gate, stop hitting it for a while so the
// flagged network is not hammered further.
const GATE_COOLDOWN_MS = 10 * 60 * 1000;
let gateUntil = 0;

/** Clear a gate cooldown, e.g. after the user supplies a valid cookie. */
export function resetSongsterrGate(): void {
    gateUntil = 0;
}

// Songsterr metadata and video-points are stable; cache them so normal use
// (opening tab config pages) does not trigger the anti-bot gate.
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const metaCache = new Map<number, { at: number; value: SongsterrMeta }>();
const pointsCache = new Map<string, { at: number; value: SongsterrVideoPointEntry[] }>();

async function fetchJson<T>(url: string): Promise<T> {
    if (Date.now() < gateUntil) {
        throw new Error(
            "Songsterr recently asked for a human verification on this network; " +
                "waiting a few minutes before retrying. You can also set the Songsterr cookie in Settings.",
        );
    }
    const response = await fetch(url, {
        headers: songsterrApiHeaders(),
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) {
        if (response.status === 429 || response.headers.get("x-gate") === "challenge") {
            gateUntil = Date.now() + GATE_COOLDOWN_MS;
            throw new Error(
                "Songsterr is asking for a human verification (reCAPTCHA) for this network. " +
                    'Open songsterr.com in your browser, complete the "Quick check", then set your ' +
                    "songsterr.com Cookie header in Settings → Songsterr (or the SONGSTERR_COOKIE env var).",
            );
        }
        throw new Error(`Songsterr API ${response.status} for ${url}`);
    }
    return await response.json() as T;
}

export async function fetchSongsterrMeta(songId: number): Promise<SongsterrMeta> {
    const cached = metaCache.get(songId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
        return cached.value;
    }

    const meta = await fetchJson<{
        songId: number;
        revisionId: number;
        artist?: string;
        title?: string;
        image?: string;
        tracks?: { name?: string; instrument?: string }[];
    }>(`${SONGSTERR_API_BASE}/api/meta/${songId}`);

    const result: SongsterrMeta = {
        songId: meta.songId ?? songId,
        revisionId: meta.revisionId,
        artist: meta.artist ?? "",
        title: meta.title ?? "",
        image: meta.image,
        tracks: Array.isArray(meta.tracks) ? meta.tracks : [],
    };
    metaCache.set(songId, { at: Date.now(), value: result });
    return result;
}

// Timing the user fetched with their own browser and pasted in (Songsterr can refuse this server outright). It is kept
// on disk, so it survives a restart, and it is read before the network is tried.
const pastedPointsFile = (songId: number, revisionId: number) => path.join(dataDir, "songsterr-points", `${songId}-${revisionId}.json`);

/** Keep video-points JSON from the browser: the array Songsterr's `/api/video-points/<song>/<revision>/list` returns. */
export async function savePastedVideoPoints(songId: number, revisionId: number, raw: unknown): Promise<number> {
    const entries = (typeof raw === "string" ? JSON.parse(raw) : raw) as unknown;
    if (entries === null) {
        // Not stored: Songsterr answers null to a request that is not its own player's (a page opened directly, say), so null
        // says nothing about whether the song has timing
        throw new Error("That is null: Songsterr only gives the timing to its own player. Copy the answer of the video-points request from the browser's DevTools (Network tab) while the song is open on Songsterr.");
    }
    const valid = (Array.isArray(entries) ? entries : []).filter((e): e is SongsterrVideoPointEntry =>
        typeof e?.videoId === "string" && Array.isArray(e?.points) && e.points.every((p: unknown) => typeof p === "number")
    );
    if (valid.length === 0) {
        throw new Error("That is not Songsterr video timing: expected a list of recordings, each with a videoId and points.");
    }
    await Deno.mkdir(path.dirname(pastedPointsFile(songId, revisionId)), { recursive: true });
    await Deno.writeTextFile(pastedPointsFile(songId, revisionId), JSON.stringify(valid));
    pointsCache.set(`${songId}:${revisionId}`, { at: Date.now() + 1000 * 60 * 60 * 24 * 365, value: valid });
    return valid.length;
}

export async function fetchSongsterrVideoPoints(
    songId: number,
    revisionId: number,
): Promise<SongsterrVideoPointEntry[]> {
    const key = `${songId}:${revisionId}`;
    const cached = pointsCache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
        return cached.value;
    }
    try {
        const pasted = JSON.parse(await Deno.readTextFile(pastedPointsFile(songId, revisionId))) as SongsterrVideoPointEntry[];
        pointsCache.set(key, { at: Date.now() + 1000 * 60 * 60 * 24 * 365, value: pasted });
        return pasted;
    } catch {
        // nothing pasted: ask Songsterr
    }

    const entries = await fetchJson<SongsterrVideoPointEntry[]>(
        `${SONGSTERR_API_BASE}/api/video-points/${songId}/${revisionId}/list`,
    );
    const result = Array.isArray(entries) ? entries.filter((e) => typeof e?.videoId === "string" && Array.isArray(e?.points)) : [];
    pointsCache.set(key, { at: Date.now(), value: result });
    return result;
}

function featureLabel(feature: string | null): string {
    switch ((feature ?? "").toLowerCase()) {
        case "":
            return "Full mix (Songsterr default)";
        case "backing":
            return "Backing track";
        case "solo":
            return "Solo";
        case "playthrough":
            return "Playthrough";
        case "alternative":
            return "Alternative";
        default:
            return feature!;
    }
}

const titleCache = new Map<string, { title: string; author: string } | null>();

/** A video's title and channel from YouTube's public oEmbed answer; null when it has none (removed, private). */
async function youtubeTitle(videoId: string): Promise<{ title: string; author: string } | null> {
    if (titleCache.has(videoId)) {
        return titleCache.get(videoId) ?? null;
    }
    let found: { title: string; author: string } | null = null;
    try {
        const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
            const body = await res.json() as { title?: string; author_name?: string };
            if (body.title) {
                found = { title: body.title, author: body.author_name ?? "" };
            }
        }
    } catch {
        // no title: the picker falls back to the video id
    }
    titleCache.set(videoId, found);
    return found;
}

/**
 * List the audio sources Songsterr has timing for, best matches first.
 *
 * @param expectedBars Number of performed bars in the local tab (used to flag
 *   sources whose point count lines up with the tab).
 */
export async function listSongsterrSources(
    songId: number,
    revisionId: number,
    expectedBars: number,
): Promise<SongsterrAudioSource[]> {
    const entries = await fetchSongsterrVideoPoints(songId, revisionId);

    const seen = new Set<string>();
    const sources: SongsterrAudioSource[] = [];
    for (const entry of entries) {
        const key = `${entry.videoId}:${entry.points.length}`;
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        sources.push({
            videoId: entry.videoId,
            feature: entry.feature ?? null,
            label: featureLabel(entry.feature ?? null),
            pointCount: entry.points.length,
            matchesTab: expectedBars > 0 && Math.abs(entry.points.length - expectedBars) <= 1,
            status: entry.status ?? "unknown",
        });
    }

    sources.sort((a, b) => {
        if (a.matchesTab !== b.matchesTab) {
            return a.matchesTab ? -1 : 1;
        }
        const aDefault = a.feature === null ? 0 : 1;
        const bDefault = b.feature === null ? 0 : 1;
        if (aDefault !== bDefault) {
            return aDefault - bDefault;
        }
        return a.pointCount - b.pointCount;
    });

    await Promise.all(sources.map(async (source) => {
        const found = await youtubeTitle(source.videoId);
        if (found) {
            source.title = found.title;
            source.author = found.author;
        }
    }));

    return sources;
}

export interface ExactSyncResult {
    syncMethod: "advanced";
    simpleSync: number;
    advancedSync: string;
    /** Number of points mapped. */
    mappedPoints: number;
    /** How the points were mapped onto the tab. */
    mapping: "performed" | "notated";
    firstPointMs: number;
    lastPointMs: number;
}

/**
 * Turn Songsterr `points` (seconds, one per performed measure) into our sync
 * directives (`\sync <bar> <occurrence> <ms>`), anchoring each point to the tab
 * bar that is played at that position.
 *
 * Returns null when the point count does not line up with the tab, so the
 * caller can fall back to the DSP engine instead of emitting a wrong sync.
 */
export function buildExactSync(
    points: number[],
    performedBars: TimelinePerformedBar[],
    notatedBarCount: number,
): ExactSyncResult | null {
    if (!points.length) {
        return null;
    }

    const targets: { barIndex: number; occurrence: number }[] = [];
    let mapping: "performed" | "notated";

    if (performedBars.length > 0 && Math.abs(points.length - performedBars.length) <= 1) {
        mapping = "performed";
        for (let i = 0; i < points.length; i++) {
            const bar = performedBars[Math.min(i, performedBars.length - 1)];
            targets.push({ barIndex: bar.barIndex, occurrence: bar.occurrence });
        }
    } else if (notatedBarCount > 0 && Math.abs(points.length - notatedBarCount) <= 1) {
        mapping = "notated";
        for (let i = 0; i < points.length; i++) {
            targets.push({ barIndex: Math.min(i, notatedBarCount - 1), occurrence: 0 });
        }
    } else {
        return null;
    }

    const lines: string[] = [];
    let lastBar = -1;
    let lastOccurrence = -1;
    for (let i = 0; i < points.length; i++) {
        const target = targets[i];
        const ms = Math.max(0, Math.round(points[i] * 1000));
        // Skip a duplicate mapping (e.g. a trailing entry for the same bar).
        if (target.barIndex === lastBar && target.occurrence === lastOccurrence) {
            continue;
        }
        lastBar = target.barIndex;
        lastOccurrence = target.occurrence;
        lines.push(`\\sync ${target.barIndex} ${target.occurrence} ${ms}`);
    }

    if (!lines.length) {
        return null;
    }

    return {
        syncMethod: "advanced",
        simpleSync: Math.max(0, Math.round(points[0] * 1000)),
        advancedSync: lines.join("\n"),
        mappedPoints: lines.length,
        mapping,
        firstPointMs: Math.max(0, Math.round(points[0] * 1000)),
        lastPointMs: Math.max(0, Math.round(points[points.length - 1] * 1000)),
    };
}

/**
 * Fetch the points for one specific video and build an exact sync for the tab.
 */
export async function exactSyncForVideo(
    songId: number,
    revisionId: number,
    videoId: string,
    performedBars: TimelinePerformedBar[],
    notatedBarCount: number,
): Promise<ExactSyncResult | null> {
    const entries = await fetchSongsterrVideoPoints(songId, revisionId);
    const candidates = entries.filter((e) => e.videoId === videoId);
    if (!candidates.length) {
        return null;
    }

    // The same video can have several point-sets (one per synced revision);
    // prefer the one whose point count lines up with this tab.
    candidates.sort((a, b) => {
        const da = Math.abs(a.points.length - performedBars.length);
        const db = Math.abs(b.points.length - performedBars.length);
        return da - db;
    });

    for (const entry of candidates) {
        const result = buildExactSync(entry.points, performedBars, notatedBarCount);
        if (result) {
            return result;
        }
    }
    return null;
}
