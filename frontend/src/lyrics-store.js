import { reactive } from "vue";
import { baseURL } from "./app.js";

/**
 * The lyrics of each song, shared by every widget that shows them. One lookup serves them all, and the
 * timing offset is one value: nudge it in the Lyrics box and the Next Lyric box follows at once.
 */
const entries = reactive({});
const loading = new Map();
const saveTimers = new Map();

/** The reactive state for a song: { lyrics, status: loading|fetching|ready|error, error } */
export function lyricsEntry(tabId) {
    if (!entries[tabId]) {
        entries[tabId] = { lyrics: null, status: "loading", error: "" };
    }
    // Read it back: the object assigned above is plain; the one in `entries` is the reactive one
    return entries[tabId];
}

async function api(tabId, path, init) {
    const res = await fetch(baseURL + `/api/tab/${tabId}/lyrics${path}`, { credentials: "include", ...init });
    const data = await res.json();
    if (!data.ok) {
        throw new Error(data.msg || "Request failed");
    }
    return data;
}

/** Look the lyrics up again (a refresh keeps the saved timing offset). */
export async function lookUpLyrics(tabId) {
    const entry = lyricsEntry(tabId);
    entry.status = "fetching";
    try {
        entry.lyrics = (await api(tabId, "/fetch", { method: "POST" })).lyrics;
        entry.status = "ready";
    } catch (e) {
        entry.error = e.message;
        entry.status = "error";
    }
}

/** Load a song's lyrics once per page; every caller gets the same result. The first open also looks them up. */
export function loadLyrics(tabId) {
    if (!loading.has(tabId)) {
        const entry = lyricsEntry(tabId);
        loading.set(
            tabId,
            (async () => {
                try {
                    const { lyrics } = await api(tabId, "");
                    if (lyrics) {
                        entry.lyrics = lyrics;
                        entry.status = "ready";
                    } else {
                        await lookUpLyrics(tabId);
                    }
                } catch (e) {
                    entry.error = e.message;
                    entry.status = "error";
                }
            })(),
        );
    }
    return loading.get(tabId);
}

/** Shift lyric timing by this many seconds. Applied everywhere straight away, saved a moment later. */
export function setLyricsOffset(tabId, offset) {
    const entry = lyricsEntry(tabId);
    if (!entry.lyrics) {
        return;
    }
    entry.lyrics.offset = Number(offset) || 0;
    window.clearTimeout(saveTimers.get(tabId));
    saveTimers.set(
        tabId,
        window.setTimeout(() => {
            api(tabId, "/offset", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ offset: entry.lyrics.offset }),
            }).catch((e) => console.error("[lyrics] saving offset failed:", e));
        }, 400),
    );
}
