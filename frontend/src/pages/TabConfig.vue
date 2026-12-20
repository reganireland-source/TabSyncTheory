<script>
import { defineComponent } from "vue";
import { baseURL, checkFetch, convertAlphaTexSyncPoint, generalError } from "../app.js";
import { notify } from "../notify.js";
import Vue3Dropzone from "@jaxtheprime/vue3-dropzone";
import { supportedAudioFormatCommaString, supportedFormatCommaString } from "../../../backend/common.js";
import SyncOptions from "../components/SyncOptions.vue";
import SyncBadge from "../components/SyncBadge.vue";
import SyncCheck from "../components/SyncCheck.vue";
import SyncPicker from "../components/SyncPicker.vue";
import { FontAwesomeIcon } from "../icon.ts";

const alphaTab = await import("@coderline/alphatab");

export default defineComponent({
    components: { SyncOptions, SyncBadge, SyncCheck, SyncPicker, Vue3Dropzone, FontAwesomeIcon },
    data() {
        return {
            tabID: -1,
            tab: {},
            page: "",
            youtubeURL: "",
            youtubeList: [],
            audioList: [],
            // isLocalIP: false,
            supportedFormatCommaString,
            supportedAudioFormatCommaString,
            filePath: "",
            tabFiles: [],
            audioFiles: [],
            isLoading: true,
            isUploading: false,
            showOpenButtons: false,
            separateBusy: false,
            separateJob: null,
            separatePollTimer: null,
            autoSyncingFilename: null,
            audioSearchQuery: "",
            spotifyResults: [],
            youtubeResults: [],
            audioSearching: false,
            audioDownloadingId: null,
            songsterrSources: null,
            songsterrApplying: null,
            songsterrShowAll: false,
            pastedTiming: "",
            pastingTiming: false,
            // Which sync UI to show: Songsterr's exact timing (when this tab has
            // reference sources) or the manual/auto Simple + Advanced controls.
            syncMode: "manual",
            syncModeInitialized: false,
        };
    },
    async mounted() {
        this.tabID = this.$route.params.id;
        this.page = this.$route.path.split("/").pop();

        try {
            await this.load();
        } catch (e) {
            generalError(e);
        }

        // Load the exact (Songsterr reference) audio sources, if this tab has a
        // Songsterr origin.
        await this.loadSongsterrSources();

        // Resume polling if a separation job is already running (e.g. page reload)
        try {
            const status = await this.getSeparateStatus();
            if (status.busy) {
                this.startSeparatePolling();
            }
        } catch (e) {
            // Ignore, the user can still press the button
        }

        //this.isLocalIP = !!isPrivateIP(window.location.hostname);
    },
    beforeUnmount() {
        this.stopSeparatePolling();
    },
    computed: {
        // The recording Songsterr itself plays with this tab, if its timing fits the tab's bars: the one to offer first
        bestSongsterrSource() {
            const sources = this.songsterrSources?.sources ?? [];
            const fitting = sources.filter((s) => s.matchesTab);
            return fitting.find((s) => s.feature === null) ?? fitting[0] ?? null;
        },
    },
    methods: {
        async load() {
            this.isLoading = true;
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}`, {
                    credentials: "include",
                });
                await checkFetch(res);
                const data = await res.json();
                this.tab = data.tab;
                this.youtubeList = data.youtubeList;
                this.audioList = data.audioList;
                this.filePath = data.filePath;
                this.showOpenButtons = data.showOpenButtons;

                // Pre-fill the audio search with the tab's artist + title.
                if (!this.audioSearchQuery) {
                    this.audioSearchQuery = [data.tab.artist, data.tab.title]
                        .filter(Boolean)
                        .join(" ")
                        .trim();
                }
            } finally {
                this.isLoading = false;
            }
        },

        async submitInfo() {
            try {
                const tabID = this.$route.params.id;
                const res = await fetch(baseURL + `/api/tab/${tabID}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        title: this.tab.title,
                        artist: this.tab.artist,
                        public: this.tab.public,
                    }),
                });

                await checkFetch(res);

                notify({
                    text: "Tab info updated successfully",
                    type: "success",
                });
            } catch (e) {
                generalError(e);
            }
        },
        async addYoutube() {
            try {
                // Validate URL
                const url = this.youtubeURL;

                const obj = new URL(url);

                if (obj.hostname !== "www.youtube.com" && obj.hostname !== "music.youtube.com") {
                    throw new Error("Invalid YouTube URL");
                }

                // Get ?v
                const videoID = obj.searchParams.get("v");
                if (!videoID) {
                    throw new Error("Invalid YouTube URL, no ?v= params?");
                }

                // Send to api (/tab/:id/youtube)
                const tabID = this.tab.id;

                const res = await fetch(baseURL + `/api/tab/${tabID}/youtube`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        videoID,
                    }),
                });

                await checkFetch(res);
                this.youtubeURL = "";

                await this.load();
            } catch (e) {
                generalError(e);
            }
        },

        async saveYoutube(video) {
            let res;
            try {
                const tabID = this.tab.id;
                res = await fetch(baseURL + `/api/tab/${tabID}/youtube/${video.videoID}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: video.syncMethod,
                        simpleSync: video.simpleSync,
                        advancedSync: video.advancedSync,
                    }),
                });

                await checkFetch(res);

                notify({
                    text: "YouTube video updated successfully",
                    type: "success",
                });
            } catch (e) {
                generalError(e);
            }
        },

        async removeYoutube(video) {
            try {
                if (!confirm("Are you sure you want to remove this YouTube video?")) {
                    return;
                }

                const tabID = this.tab.id;

                const res = await fetch(baseURL + `/api/tab/${tabID}/youtube/${video.videoID}`, {
                    method: "DELETE",
                    credentials: "include",
                });

                await checkFetch(res);

                notify({
                    text: "YouTube video removed successfully",
                    type: "success",
                });

                await this.load();
            } catch (e) {
                generalError(e);
            }
        },

        async uploadTab() {
            this.isUploading = true;
            try {
                if (this.tabFiles.length === 0) {
                    throw new Error("Please select a file to upload");
                }

                const file = this.tabFiles[0].file;

                // Try to parse the file with AlphaTab to ensure it's valid
                const data = await file.arrayBuffer();

                const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
                    new Uint8Array(data),
                    new alphaTab.Settings(),
                );

                const formData = new FormData();
                formData.append("file", file);

                const response = await fetch(baseURL + `/api/tab/${this.tabID}/replace`, {
                    method: "POST",
                    credentials: "include",
                    body: formData,
                });

                await checkFetch(response);
                notify({
                    text: "Tab file uploaded and replaced successfully",
                    type: "success",
                });
                this.$router.push(`/tab/${this.tabID}`);
            } catch (error) {
                notify({
                    text: error.message,
                    type: "error",
                });
            } finally {
                this.isUploading = false;
            }
        },

        async uploadAudio() {
            this.isUploading = true;
            try {
                if (this.audioFiles.length === 0) {
                    throw new Error("Please select a file to upload");
                }

                const file = this.audioFiles[0].file;
                const formData = new FormData();
                formData.append("file", file);

                const response = await fetch(baseURL + `/api/tab/${this.tabID}/audio`, {
                    method: "POST",
                    credentials: "include",
                    body: formData,
                });

                await checkFetch(response);
                notify({
                    text: "Upload audio successfully",
                    type: "success",
                });
                this.$refs.audioDropzone.clearFiles();
                await this.load();
            } catch (error) {
                notify({
                    text: error.message,
                    type: "error",
                });
            } finally {
                this.isUploading = false;
            }
        },

        // Save the sync chosen in the picker for one recording
        async saveSync(audio, sync) {
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tab.id}/audio/${encodeURIComponent(audio.filename)}`, {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(sync),
                });
                await checkFetch(res);
                notify({ text: "Sync saved.", type: "success" });
                await this.load();
            } catch (e) {
                generalError(e);
            }
        },

        async saveAudio(audio) {
            let res;
            try {
                const tabID = this.tab.id;
                const encoded = encodeURIComponent(audio.filename);
                res = await fetch(baseURL + `/api/tab/${tabID}/audio/${encoded}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: audio.syncMethod,
                        simpleSync: audio.simpleSync,
                        advancedSync: audio.advancedSync,
                    }),
                });

                await checkFetch(res);

                notify({
                    text: "Updated successfully",
                    type: "success",
                });
            } catch (e) {
                generalError(e);
            }
        },

        async autoSync(audio, method = "auto") {
            try {
                this.autoSyncingFilename = audio.filename;
                const tabID = this.tab.id;
                const encoded = encodeURIComponent(audio.filename);
                const res = await fetch(baseURL + `/api/tab/${tabID}/audio/${encoded}/auto-sync?method=${method}`, {
                    method: "POST",
                    credentials: "include",
                });
                await checkFetch(res);
                const data = await res.json();
                const conf = data.confidenceLevel || "unknown";
                const parts = [`Auto-sync complete (${data.syncMethod} sync, confidence: ${conf})`];
                if (data.hasRepeats) {
                    parts.push("This tab uses repeats — verify the sync.");
                }
                if (conf === "poor") {
                    parts.push("Low confidence — verify the sync or adjust the offset.");
                }
                notify({
                    text: parts.join(" "),
                    type: data.hasRepeats || conf === "poor" ? "warning" : "success",
                });
                await this.load();
            } catch (e) {
                generalError(e);
            } finally {
                this.autoSyncingFilename = null;
            }
        },

        async loadSongsterrSources() {
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/songsterr-sources`, {
                    credentials: "include",
                });
                await checkFetch(res);
                this.songsterrSources = await res.json();
            } catch (e) {
                this.songsterrSources = { available: false };
            }

            // Default to Songsterr's exact timing whenever it is available. The
            // user can switch to the manual controls with the toggle above the
            // audio list.
            if (!this.syncModeInitialized) {
                this.syncMode = this.songsterrSources?.available ? "songsterr" : "manual";
                this.syncModeInitialized = true;
            }
        },

        // The console snippet that fetches this song's timing inside the user's own songsterr.com tab
        timingSnippet() {
            const { songId, revisionId } = this.songsterrSources ?? {};
            return `copy(await (async () => { const m = await fetch('/api/meta/${songId}').then(r => r.json()); for (const rev of [${revisionId}, m.revisionId]) { const t = await fetch('/api/video-points/${songId}/' + rev + '/list').then(r => r.text()); if (t && t !== 'null') { console.log('found timing for revision', rev); return t; } } console.log('Songsterr has no video timing for this song'); return 'null'; })())`;
        },

        async submitPastedTiming() {
            try {
                this.pastingTiming = true;
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/songsterr-points`, {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ json: this.pastedTiming }),
                });
                await checkFetch(res);
                this.pastedTiming = "";
                notify({ text: "Songsterr timing saved.", type: "success" });
                await this.loadSongsterrSources();
            } catch (e) {
                generalError(e);
            } finally {
                this.pastingTiming = false;
            }
        },

        async applySongsterrSource(source) {
            try {
                this.songsterrApplying = source.videoId;
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/songsterr-sources`, {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ videoId: source.videoId }),
                });
                await checkFetch(res);
                const data = await res.json();
                notify({
                    text: `Downloaded and synced to Songsterr's timing (${data.mappedPoints} bars, exact).`,
                    type: "success",
                });
                await this.load();
                this.syncMode = "songsterr";
            } catch (e) {
                generalError(e);
            } finally {
                this.songsterrApplying = null;
            }
        },

        async searchAudio() {
            const q = this.audioSearchQuery.trim();
            if (!q) {
                return;
            }
            this.audioSearching = true;
            this.spotifyResults = [];
            this.youtubeResults = [];
            try {
                const res = await fetch(
                    baseURL + `/api/import/audio/search?q=${encodeURIComponent(q)}`,
                    { credentials: "include" },
                );
                await checkFetch(res);
                const data = await res.json();
                this.spotifyResults = data.spotify || [];
                this.youtubeResults = data.youtube || [];

                const errors = data.errors || {};
                if (errors.youtube) {
                    notify({
                        text: "YouTube search failed: " + errors.youtube,
                        type: "warning",
                    });
                }
                if (errors.spotify) {
                    notify({
                        text: "Spotify search failed: " + errors.spotify,
                        type: "warning",
                    });
                }
            } catch (e) {
                generalError(e);
            } finally {
                this.audioSearching = false;
            }
        },

        async downloadAudio(result, source) {
            try {
                this.audioDownloadingId = result.id;
                const res = await fetch(baseURL + "/api/import/audio", {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        tabId: this.tab.id,
                        url: result.webpageUrl,
                        source: source || "youtube",
                    }),
                });
                await checkFetch(res);
                const dl = await res.json();
                notify({
                    text: "Audio downloaded and attached",
                    type: "success",
                });
                this.spotifyResults = [];
                this.youtubeResults = [];
                this.audioSearchQuery = "";
                await this.load();

                // Auto-sync the freshly downloaded audio so it is ready to play.
                const added = this.audioList.find((a) => a.filename === dl.filename);
                if (added) {
                    await this.autoSync(added);
                }
            } catch (e) {
                generalError(e);
            } finally {
                this.audioDownloadingId = null;
            }
        },

        async removeAudio(audio) {
            try {
                if (!confirm("Are you sure you want to remove this audio file?")) {
                    return;
                }

                const tabID = this.tab.id;
                const encoded = encodeURIComponent(audio.filename);

                const res = await fetch(baseURL + `/api/tab/${tabID}/audio/${encoded}`, {
                    method: "DELETE",
                    credentials: "include",
                });

                await checkFetch(res);

                notify({
                    text: "The audio file has been removed successfully",
                    type: "success",
                });

                await this.load();
            } catch (e) {
                generalError(e);
            }
        },

        async getSeparateStatus() {
            const res = await fetch(baseURL + "/api/separate/status", {
                credentials: "include",
            });
            await checkFetch(res);
            return await res.json();
        },

        /**
         * Whether the filename is already a separated stem (e.g. song_bass.ogg)
         * or a muted mix (e.g. song_muted-bass.ogg). Those are outputs of the
         * separation feature and cannot be separated again.
         */
        isSeparatedStem(filename) {
            return /_(bass|guitar|drums|muted-(bass|guitar|drums))(\.[^.]+)?$/.test(filename);
        },

        async separateAudio(audio) {
            await this.startSeparationJob(
                audio,
                "Separate this audio into bass, drums and guitar tracks?",
                "separate",
                {},
            );
        },

        async muteAudio(audio, stem) {
            await this.startSeparationJob(
                audio,
                `Mute the ${stem} track? This creates a new audio file without it.`,
                "mute",
                { stem },
            );
        },

        /**
         * Common flow for starting a separation (or mute) job: confirm, check
         * the server is not busy, ask for the AI model download consent, then
         * POST to the matching endpoint and begin polling.
         */
        async startSeparationJob(audio, confirmText, operation, extraBody) {
            if (this.separateBusy) {
                return;
            }

            const confirmed = confirm(
                confirmText + "\n\nThis may take a few minutes and will use high CPU/RAM while running.",
            );
            if (!confirmed) {
                return;
            }

            let status;
            try {
                status = await this.getSeparateStatus();
            } catch (e) {
                generalError(e);
                return;
            }

            if (status.busy) {
                notify({
                    text: "Another separation task is already in progress. Please wait for it to finish.",
                    type: "error",
                });
                return;
            }

            let downloadModel = false;
            const missing = [];
            if (!status.modelInstalled) {
                missing.push("- htdemucs_6s_fp16weights.onnx (~136 MB)");
            }
            if (!status.ortInstalled) {
                missing.push("- onnxruntime-node v1.27.0 (~96 MB)");
            }
            if (missing.length > 0) {
                const agree = confirm(
                    "The AI model / runtime is not downloaded yet.\n\n" +
                        "Files to download:\n" +
                        missing.join("\n") +
                        "\n\nDownload them now?",
                );
                if (!agree) {
                    return;
                }
                downloadModel = true;
            }

            try {
                const tabID = this.tab.id;
                const encoded = encodeURIComponent(audio.filename);
                const res = await fetch(baseURL + `/api/tab/${tabID}/audio/${encoded}/${operation}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ downloadModel, ...extraBody }),
                });
                await checkFetch(res);
                this.startSeparatePolling();
            } catch (e) {
                generalError(e);
            }
        },

        startSeparatePolling() {
            this.separateBusy = true;
            this.separateJob = null;

            const poll = async () => {
                let status;
                try {
                    status = await this.getSeparateStatus();
                } catch (e) {
                    this.stopSeparatePolling();
                    generalError(e);
                    return;
                }
                this.separateJob = status.job;
                if (status.busy) {
                    return;
                }
                this.stopSeparatePolling();

                const job = status.job;
                if (job && job.phase === "done") {
                    const names = Object.values(job.result || {}).map((p) => p.split(/[\\/]/).pop());
                    const isMute = job.operation === "mute";
                    notify({
                        text: (isMute ? "Mute completed: " : "Separation completed: ") + names.join(", "),
                        type: "success",
                    });
                    await this.load();
                } else if (job && job.phase === "error") {
                    notify({
                        text: (job.operation === "mute" ? "Mute failed: " : "Separation failed: ") + (job.error || "Unknown error"),
                        type: "error",
                    });
                }
            };

            poll();
            this.separatePollTimer = setInterval(poll, 5000);
        },

        stopSeparatePolling() {
            if (this.separatePollTimer) {
                clearInterval(this.separatePollTimer);
                this.separatePollTimer = null;
            }
            this.separateBusy = false;
        },

        separatePhaseLabel() {
            if (!this.separateJob) {
                return "";
            }
            const isMute = this.separateJob.operation === "mute";
            switch (this.separateJob.phase) {
                case "download":
                    return "Downloading AI model";
                case "decode":
                    return "Decoding";
                case "separate":
                    return isMute ? `Muting ${this.separateJob.stem} track` : "Separating tracks";
                case "encode":
                    return "Encoding";
                case "done":
                    return "Done";
                case "error":
                    return "Failed";
                default:
                    return this.separateJob.phase;
            }
        },

        separatePercent() {
            const job = this.separateJob;
            if (!job) {
                return 100;
            }
            if (typeof job.overall === "number") {
                return Math.min(100, Math.max(0, Math.round(job.overall)));
            }
            if (job.total <= 0) {
                return 100;
            }
            return Math.min(100, Math.round((job.current / job.total) * 100));
        },

        formatEta(ms) {
            if (!ms || ms <= 0) {
                return "";
            }
            const totalSeconds = Math.round(ms / 1000);
            const minutes = Math.floor(totalSeconds / 60);
            const seconds = totalSeconds % 60;
            return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
        },

        dropzoneError(err) {
            console.log(err);
            let error = err.type;
            notify({
                text: error,
                type: "error",
            });
        },

        getAudioURL(tabID, filename) {
            return baseURL + `/api/tab/${tabID}/audio/${encodeURIComponent(filename)}`;
        },

        exportGpUrl(audio) {
            return baseURL + `/api/tab/${this.tabID}/export-gp/${encodeURIComponent(audio.filename)}`;
        },

        testInPlayer(audio) {
            this.$router.push({
                path: `/tab/${this.tabID}`,
                query: { audio: "audio-" + audio.filename },
            });
        },

        async openFolder() {
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/open-folder`, {
                    method: "POST",
                    credentials: "include",
                });
                await checkFetch(res);
                notify({ text: "Opened folder in file manager", type: "success" });
            } catch (e) {
                notify({ text: e.message || e, type: "error" });
            }
        },

        async openExternal() {
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/open-external`, {
                    method: "POST",
                    credentials: "include",
                });
                await checkFetch(res);
                notify({ text: "Opened with external application", type: "success" });
            } catch (e) {
                notify({ text: e.message || e, type: "error" });
            }
        },
    },
});
</script>

<template>
    <div class="my-container container" v-if="!isLoading">
        <div class="mt-4 mb-4">
            <router-link :to="`/tab/${tab.id}`" class="btn btn-primary">
                <font-awesome-icon :icon='["fas", "arrow-left"]' />
                Back to Tab
            </router-link>

            <button class="btn btn-secondary ms-2" @click.prevent="openFolder" v-if="showOpenButtons">
                <font-awesome-icon :icon='["fas", "folder"]' />
                Open Folder
            </button>

            <button class="btn btn-secondary ms-2" @click.prevent="openExternal" v-if="showOpenButtons">
                <font-awesome-icon :icon='["fas", "file"]' />
                Edit with External Tool...
            </button>

            <div class="mt-3">
                Editing: {{ tab.artist }} - {{ tab.title }}
            </div>
        </div>

        <div class="menu">
            <div class="btn-group" role="group">
                <router-link :to="`/tab/${tab.id}/edit/info`" class="btn btn-secondary">Info</router-link>
                <router-link :to="`/tab/${tab.id}/edit/audio`" class="btn btn-secondary">Youtube & Audio files</router-link>
                <router-link :to="`/tab/${tab.id}/edit/tab-file`" class="btn btn-secondary">Tab file</router-link>
            </div>
        </div>

        <!-- Info Page -->
        <div v-if='this.page === "info"'>
            <h2 class="mt-4 mb-4">Info</h2>
            <form>
                <!-- Tab Name -->
                <div class="mb-3">
                    <label for="tabName" class="form-label">Name</label>
                    <input type="text" class="form-control" id="tabName" v-model="tab.title">
                </div>

                <!-- Artist -->
                <div class="mb-3">
                    <label for="tabArtist" class="form-label">Artist</label>
                    <input type="text" class="form-control" id="tabArtist" v-model="tab.artist">
                </div>

                <!-- Public (Dropdown) -->
                <div class="mb-3">
                    <label for="tabPublic" class="form-label">Share to public</label>
                    <select class="form-control" id="tabPublic" v-model="tab.public">
                        <option :value="false">Private</option>
                        <option :value="true">Public</option>
                    </select>
                </div>

                <!-- Save -->
                <button type="submit" class="btn btn-primary me-2" @click.prevent="submitInfo()">Save</button>
            </form>
        </div>

        <!-- Audio Page -->
        <div v-else-if='this.page === "audio"'>
            <h3 class="mt-4 mb-2">Youtube</h3>

            <!-- Show alert if using a local ip -->
            <div class="alert alert-info mt-3" role="alert">
                Tip: Youtube videos may not work on a private ip (such as 127.0.0.1). Please use <strong>localhost</strong> or other hostname.
            </div>

            <div class="mb-3">
                <label for="basic-url" class="form-label">Youtube URL</label>
                <div class="input-group">
                    <input type="text" class="form-control" id="basic-url" placeholder="" v-model="youtubeURL">
                    <button class="btn btn-primary" type="button" @click.prevent="addYoutube()">Add</button>
                </div>
            </div>

            <div class="mb-4">
                <!-- Youtube Item -->
                <div v-for="video in youtubeList" :key="video.id" class="mb-3 pb-5 youtube-item">
                    <iframe
                        width="355"
                        height="200"
                        :src="`https://www.youtube.com/embed/${video.videoID}`"
                        title="YouTube video player"
                        frameborder="0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowfullscreen
                    ></iframe>

                    <div class="info">
                        <div class="mb-3">
                            <strong>Video ID:</strong> <a :href="`https://www.youtube.com/watch?v=${video.videoID}`" target="_blank">{{ video.videoID }}</a>
                        </div>

                        <SyncOptions
                            :syncMethod="video.syncMethod"
                            :simpleSync="video.simpleSync"
                            :advancedSync="video.advancedSync"
                            @update:syncMethod="video.syncMethod = $event"
                            @update:simpleSync="video.simpleSync = $event"
                            @update:advancedSync="video.advancedSync = $event"
                        />

                        <button class="btn btn-primary" @click.prevent="saveYoutube(video)">Save</button>
                    </div>

                    <div class="buttons">
                        <div class="btn-group">
                            <button class="btn btn-danger" @click="removeYoutube(video)">Remove</button>
                        </div>
                    </div>
                </div>
            </div>

            <div
                class="mb-5 songsterr-box"
                v-if="songsterrSources && songsterrSources.available && ((songsterrSources.sources && songsterrSources.sources.length) || songsterrSources.error)"
            >
                <h3 class="mb-2">Songsterr exact sync
                    <span class="badge bg-success align-middle">recommended</span>
                </h3>
                <div v-if="bestSongsterrSource" class="alert alert-success d-flex justify-content-between align-items-center gap-3">
                    <div>
                        <strong>{{ songsterrSources.artist }} - {{ songsterrSources.title }}</strong>:
                        Songsterr's own recording ({{ bestSongsterrSource.label }}) was found, and its timing fits this tab bar for bar.
                        <div class="small">
                            Download it as an MP3 and the tab lines up exactly: no offset to hunt for, and no drift.
                            <a :href="`https://www.youtube.com/watch?v=${bestSongsterrSource.videoId}`" target="_blank">Listen first</a>
                        </div>
                    </div>
                    <button
                        class="btn btn-primary flex-shrink-0"
                        :disabled="songsterrApplying !== null || audioDownloadingId !== null"
                        @click="applySongsterrSource(bestSongsterrSource)"
                    >
                        {{ songsterrApplying === bestSongsterrSource.videoId ? "Downloading..." : "Download MP3 and sync" }}
                    </button>
                </div>
                <p v-else-if="!songsterrSources.error" class="text-secondary">
                    Songsterr publishes measure-by-measure timing for these recordings of
                    <strong>{{ songsterrSources.artist }} - {{ songsterrSources.title }}</strong>, but none fits this tab's bars exactly,
                    so each may be a little off.
                </p>
                <div class="text-secondary small mb-1" v-if="bestSongsterrSource && (songsterrSources.sources || []).length > 1">Other Songsterr recordings</div>
                <div v-if="songsterrSources.error" class="alert alert-warning">
                    Couldn't get Songsterr's own recording: {{ songsterrSources.error }}
                    <details v-if="/403|429/.test(songsterrSources.error)" class="small mt-2">
                        <summary>Still blocked? Let your own browser fetch it</summary>
                        <ol class="mt-1 mb-1 ps-3">
                            <li>Open <a :href="tab.songsterr?.url || `https://www.songsterr.com/a/wsa/-s${songsterrSources.songId}`" target="_blank">this song on songsterr.com</a> and wait for it to load.</li>
                            <li>Open the browser console (⌥⌘J on a Mac, Ctrl+Shift+J elsewhere), paste this line and press Enter. It tries this tab's revision, then the song's latest, and copies the timing if either has it:
                                <pre class="mb-1 user-select-all" style="white-space: pre-wrap">{{ timingSnippet() }}</pre>
                            </li>
                            <li>Paste it here:</li>
                        </ol>
                        <textarea v-model="pastedTiming" class="form-control form-control-sm mb-1" rows="2" placeholder="[{&quot;videoId&quot;: …"></textarea>
                        <button class="btn btn-sm btn-primary" :disabled="!pastedTiming.trim() || pastingTiming" @click.prevent="submitPastedTiming()">
                            {{ pastingTiming ? "Saving…" : "Use this timing" }}
                        </button>
                    </details>
                    <div v-if="/403|429/.test(songsterrSources.error)" class="small mt-1">
                        Songsterr is blocking this computer's requests. Open songsterr.com in your browser, pass its quick check, and paste the
                        Cookie header into <router-link to="/settings">Settings</router-link> (Songsterr cookie); then reload this page.
                    </div>
                </div>
                <div class="list-group">
                    <div
                        v-for="s in (songsterrShowAll ? songsterrSources.sources || [] : (songsterrSources.sources || []).slice(0, 4))"
                        :key="s.videoId + '-' + s.pointCount"
                        class="list-group-item d-flex justify-content-between align-items-center"
                    >
                        <div>
                            <div>
                                {{ s.label }}
                                <span v-if="s.matchesTab" class="badge bg-success">exact</span>
                                <span v-else class="badge bg-secondary">may be inaccurate</span>
                            </div>
                            <div class="text-muted small">
                                {{ s.pointCount }} measures ·
                                <a :href="`https://www.youtube.com/watch?v=${s.videoId}`" target="_blank">{{ s.videoId }}</a>
                            </div>
                        </div>
                        <button
                            class="btn btn-sm btn-primary"
                            :disabled="songsterrApplying !== null || audioDownloadingId !== null"
                            @click="applySongsterrSource(s)"
                        >
                            {{ songsterrApplying === s.videoId ? "Downloading..." : "Use this" }}
                        </button>
                    </div>
                </div>
                <button
                    v-if="(songsterrSources.sources || []).length > 4"
                    class="btn btn-sm btn-link px-0 mt-1"
                    @click="songsterrShowAll = !songsterrShowAll"
                >
                    {{ songsterrShowAll ? "Show fewer" : `Show all ${songsterrSources.sources.length} sources` }}
                </button>
            </div>

            <div class="mb-5">
                <h3 class="mb-5">Audio files</h3>

                <details class="mb-4" :open="!bestSongsterrSource">
                    <summary class="mb-2 text-secondary">
                        <template v-if="bestSongsterrSource">Or search Spotify and YouTube for a different recording (these are synced by listening, so they can drift)</template>
                        <template v-else>Search Spotify and YouTube for a recording</template>
                    </summary>
                    <label class="form-label">Search for the song (Spotify + YouTube)</label>
                    <div class="input-group mb-2">
                        <input
                            type="text"
                            class="form-control"
                            v-model="audioSearchQuery"
                            placeholder="Search e.g. Artist - Title"
                            @keyup.enter="searchAudio"
                        />
                        <button
                            class="btn btn-primary"
                            type="button"
                            @click="searchAudio"
                            :disabled="audioSearching"
                        >
                            {{ audioSearching ? "Searching..." : "Search" }}
                        </button>
                    </div>

                    <div v-if="spotifyResults.length" class="mb-3">
                        <div class="fw-bold mb-1">Spotify</div>
                        <div class="list-group">
                            <div
                                v-for="r in spotifyResults"
                                :key="'sp-' + r.id"
                                class="list-group-item d-flex justify-content-between align-items-center"
                            >
                                <div>
                                    <div>{{ r.title }}</div>
                                    <div class="text-muted small">
                                        {{ r.uploader }}<template v-if="r.album"> · {{ r.album }}</template>
                                        · {{ Math.floor(r.duration / 60) }}:{{ String(r.duration % 60).padStart(2, "0") }}
                                    </div>
                                </div>
                                <button
                                    class="btn btn-sm btn-outline-primary"
                                    @click="downloadAudio(r, 'spotify')"
                                    :disabled="audioDownloadingId === r.id"
                                >
                                    {{ audioDownloadingId === r.id ? "Downloading..." : "Download" }}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div v-if="youtubeResults.length" class="mb-3">
                        <div class="fw-bold mb-1">YouTube</div>
                        <div class="list-group">
                            <div
                                v-for="r in youtubeResults"
                                :key="'yt-' + r.id"
                                class="list-group-item d-flex justify-content-between align-items-center"
                            >
                                <div>
                                    <div>{{ r.title }}</div>
                                    <div class="text-muted small">
                                        {{ r.uploader }} · {{ Math.floor(r.duration / 60) }}:{{ String(r.duration % 60).padStart(2, "0") }}
                                    </div>
                                </div>
                                <button
                                    class="btn btn-sm btn-outline-primary"
                                    @click="downloadAudio(r, 'youtube')"
                                    :disabled="audioDownloadingId === r.id"
                                >
                                    {{ audioDownloadingId === r.id ? "Downloading..." : "Download" }}
                                </button>
                            </div>
                        </div>
                    </div>
                </details>

                <div class="mb-5">
                    <div v-for="audio in audioList" class="audio-item mb-3 pb-3" :key="audio.id">
                        <div>
                            <div class="mb-2">
                                <audio :src="getAudioURL(tabID, audio.filename)" controls></audio>
                            </div>

                            <a :href="getAudioURL(tabID, audio.filename)" target="_blank">{{ audio.filename }}</a>
                            <SyncBadge class="ms-2" :accuracy="audio.syncAccuracy" />
                        </div>
                        <div class="info">
                            <SyncPicker
                                :tabId="tabID"
                                :audio="audio"
                                :key="audio.filename + JSON.stringify(audio.syncAccuracy || '') + audio.simpleSync + (audio.advancedSync || '').length"
                                @save="saveSync(audio, $event)"
                                @applied="load()"
                            />
                            <div v-if="!isSeparatedStem(audio.filename)">
                                <div class="btn-group mb-3">
                                    <button
                                        class="btn btn-outline-secondary"
                                        @click.prevent="separateAudio(audio)"
                                        :disabled="separateBusy"
                                    >
                                        Separate Bass/Drums/Guitar
                                    </button>
                                    <button
                                        class="btn btn-outline-secondary"
                                        @click.prevent="muteAudio(audio, 'bass')"
                                        :disabled="separateBusy"
                                    >
                                        Mute Bass
                                    </button>
                                    <button
                                        class="btn btn-outline-secondary"
                                        @click.prevent="muteAudio(audio, 'guitar')"
                                        :disabled="separateBusy"
                                    >
                                        Mute Guitar
                                    </button>
                                </div>

                                <div
                                    v-if="separateBusy && separateJob && separateJob.filename === audio.filename"
                                    class="mb-3 separate-progress"
                                >
                                    <div class="mb-1">
                                        {{ separatePhaseLabel() }}<template v-if="typeof separateJob.overall === 'number'"> ({{ separatePercent() }}%)</template>
                                    </div>
                                    <div class="progress">
                                        <div
                                            class="progress-bar progress-bar-striped progress-bar-animated"
                                            :style="{ width: separatePercent() + '%' }"
                                        ></div>
                                    </div>
                                    <div class="text-muted small mt-1" v-if="separateJob.etaMs > 0">
                                        Estimated time remaining: {{ formatEta(separateJob.etaMs) }}
                                    </div>
                                </div>
                            </div>
                            <a
                                class="btn btn-outline-secondary ms-2"
                                :href="exportGpUrl(audio)"
                                title="Download a Guitar Pro file with this audio embedded and synced"
                            >
                                Export .gp
                            </a>
                            <button
                                class="btn btn-outline-info ms-2"
                                @click.prevent="testInPlayer(audio)"
                                title="Open the player with this audio selected and synced"
                            >
                                Test in Player
                            </button>
                        </div>
                        <div class="buttons">
                            <div class="btn-group">
                                <button class="btn btn-danger" @click="removeAudio(audio)">Remove</button>
                            </div>
                        </div>
                    </div>
                </div>

                <Vue3Dropzone
                    ref="audioDropzone"
                    v-model="audioFiles"
                    :maxFileSize="100"
                    @error="dropzoneError"
                >
                    <template #placeholder-img>&nbsp;
                    </template>
                    <template #title>
                        Drop your audio file here
                    </template>
                    <template #description>
                        Formats: mp3, ogg, flac (flac will be converted to ogg)
                    </template>
                </Vue3Dropzone>

                <button
                    @click="uploadAudio"
                    class="btn btn-primary w-100 mt-4"
                    :disabled="isUploading"
                >
                    {{ isUploading ? "Uploading..." : "Upload" }}
                </button>
            </div>
        </div>

        <!-- Tab File Page -->
        <div v-else-if='this.page === "tab-file"' class="mb-5">
            <h2 class="mt-4 mb-4">Method 1: Direct Edit</h2>
            <p>
                If you can access the file system, you can edit/replace the tab directly, the path is:<br />
                <strong>{{ filePath }}</strong>
            </p>

            <h2 class="mt-4 mb-4">Method 2: Upload and replace the tab file</h2>

            <Vue3Dropzone
                v-model="tabFiles"
                :maxFileSize="500"
                @error="dropzoneError"
            >
                <template #title>
                    Drop your tab here
                </template>
                <template #description>Supports {{ supportedFormatCommaString }}</template>
            </Vue3Dropzone>

            <button
                @click="uploadTab"
                class="btn btn-primary w-100 mt-4"
                :disabled="isUploading"
            >
                {{ isUploading ? "Uploading..." : "Upload" }}
            </button>
        </div>
    </div>
</template>

<style scoped lang="scss">
.songsterr-box {
    border: 1px solid #2e7d32;
    border-radius: 6px;
    padding: 12px 14px;
}

.sync-mode-switch {
    border: 1px solid #444;
    border-radius: 6px;
    padding: 10px 12px;
    max-width: 520px;
}

.menu {
    display: flex;
    gap: 10px;

    a {
        //text-decoration: underline;
    }
}

.youtube-item,
.audio-item {
    display: flex;
    gap: 15px;
    align-items: flex-start;
    border-bottom: 1px solid #333;
    .info {
        flex-grow: 1;
    }
    .buttons {
        align-self: center;
    }
}
</style>
