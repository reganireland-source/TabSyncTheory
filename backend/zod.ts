import * as z from "zod";

export const SignUpSchema = z.object({
    email: z.email(),
    name: z.string().min(1),
    password: z.string().min(8),
});
export type SignUpData = z.infer<typeof SignUpSchema>;

const title = z.string().min(1);
const artist = z.string().min(0);
const isPublic = z.boolean();
const isFav = z.boolean();

export const SongsterrRefSchema = z.object({
    songId: z.number(),
    revisionId: z.number(),
    url: z.string().optional(),
});
export type SongsterrRef = z.infer<typeof SongsterrRefSchema>;

export const DrillCategorySchema = z.enum(["picking", "fretting", "scales", "chords", "theory"]);
export type DrillCategory = z.infer<typeof DrillCategorySchema>;
export const DrillVerdictSchema = z.enum(["drop", "stay", "progress"]);
export type DrillVerdict = z.infer<typeof DrillVerdictSchema>;

/**
 * Drill Dog: a tab that is a technique drill. `bpm` is where the player has got to; drills are written at 100 BPM, so
 * the player's Speed % is the BPM. See docs/DRILL_DOG.md.
 */
export const DrillSchema = z.object({
    // Stable id from the catalogue: seeding never duplicates a drill or resets its progress
    slug: z.string(),
    category: DrillCategorySchema,
    summary: z.string().default(""),
    how: z.string().default(""),
    startBpm: z.number().default(60),
    bpm: z.number().default(60),
    // Loops of the drill before the comfort check
    loops: z.number().default(4),
    plays: z.number().default(0),
    // Hash of the catalogue's notes this file was built from, so a changed drill is rebuilt (progress is kept)
    texHash: z.string().optional(),
    lastPlayedAt: z.iso.datetime().optional(),
    lastVerdict: DrillVerdictSchema.optional(),
    history: z.array(z.object({ at: z.iso.datetime(), bpm: z.number(), verdict: DrillVerdictSchema })).default([]),
});
export type Drill = z.infer<typeof DrillSchema>;

export const TabInfoSchema = z.object({
    id: z.string().default("-1"),
    title: title.default("Unknown"),
    artist: artist.default(""),
    filename: z.string().default("tab.gp"),
    originalFilename: z.string().default("Unknown"),
    createdAt: z.iso.datetime().default(() => new Date().toISOString()),
    public: isPublic.default(false),
    fav: isFav.default(false),
    // When the tab was last opened (ISO date). Not required so existing
    // config.json files parse fine.
    lastAccessAt: z.iso.datetime().optional(),
    // Detected tuning name (e.g. "Standard", "Drop C", "Drop C#"). Optional so
    // older config.json files parse; the backend backfills it on first listing.
    tuning: z.string().optional(),
    // Source Songsterr song/revision, when the tab was imported from Songsterr.
    // Enables exact (Songsterr reference) syncing. Optional for older configs.
    songsterr: SongsterrRefSchema.optional(),
    // True while an import-time exact sync (Songsterr audio download) is in
    // flight, so the UI can wait for it instead of guessing.
    songsterrSyncPending: z.boolean().optional(),
    // Set on a Drill Dog drill
    drill: DrillSchema.optional(),
});
export type TabInfo = z.infer<typeof TabInfoSchema>;

export const UpdateTabInfoSchema = z.object({
    title,
    artist,
    public: isPublic,
});
export type UpdateTabInfo = z.infer<typeof UpdateTabInfoSchema>;

export const UpdateTabFavSchema = z.object({
    fav: isFav,
});
export type UpdateTabFav = z.infer<typeof UpdateTabFavSchema>;

const videoID = z.string().min(1);
const syncMethod = z.enum(["simple", "advanced"]);
const simpleSync = z.number();
const advancedSync = z.string();

export const YoutubeSchema = z.object({
    videoID,
    syncMethod: syncMethod.default("simple"),
    simpleSync: simpleSync.default(0),
    advancedSync: advancedSync.default(""),
});
export type Youtube = z.infer<typeof YoutubeSchema>;

export const YoutubeAddDataSchema = z.object({
    videoID,
});
export type YoutubeData = z.infer<typeof YoutubeAddDataSchema>;

/**
 * How well the auto-sync engine thinks it did: how many standard deviations the tab's note onsets line up with the
 * audio's beyond what chance would give (z), and a plain-language level. Only present when the sync was found by the
 * engine; a sync set or edited by hand has no accuracy to report.
 */
export const SyncAccuracySchema = z.object({
    level: z.enum(["good", "fair", "poor"]),
    z: z.number(),
    // Set by the candidate comparison: which method this is, and how it was measured (held-out onsets lined up, against
    // the share that would line up by chance, and how far the error wanders between sections, in ms)
    method: z.string().optional(),
    hitRate: z.number().optional(),
    chance: z.number().optional(),
    driftMs: z.number().optional(),
    // What the hit rate counts: "drums" (the tab's snare and kick hits) or "onsets" (every note)
    basis: z.enum(["drums", "onsets"]).optional(),
    // Where a sync came from when it was not measured here: "songsterr:<videoId>" for Songsterr's own bar times
    source: z.string().optional(),
});
export type SyncAccuracy = z.infer<typeof SyncAccuracySchema>;

export const SyncRequestSchema = z.object({
    syncMethod,
    simpleSync,
    advancedSync,
    syncAccuracy: SyncAccuracySchema.optional(),
});
export type SyncRequest = z.infer<typeof SyncRequestSchema>;

export const AudioDataSchema = z.object({
    filename: z.string().min(1),
    syncMethod: syncMethod.default("simple"),
    simpleSync: simpleSync.default(0),
    advancedSync: advancedSync.default(""),
    syncAccuracy: SyncAccuracySchema.optional(),
});

export type AudioData = z.infer<typeof AudioDataSchema>;

export const ConfigJSONSchema = z.object({
    tab: TabInfoSchema,
    audio: z.array(AudioDataSchema).default([]),
    youtube: z.array(YoutubeSchema).default([]),
});
export type ConfigJSON = z.infer<typeof ConfigJSONSchema>;
