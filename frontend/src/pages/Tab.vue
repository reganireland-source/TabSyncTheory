<script>
import {
    ActionBuffer,
    baseURL,
    checkFetch,
    connectSocketIO,
    convertAlphaTexSyncPoint,
    findPreferredTrack,
    generalError,
    getInstrumentName,
    getSetting,
    releaseWakeLock,
    requestWakeLock,
} from "../app.js";
import { defineComponent, markRaw } from "vue";
import { BDropdown, BDropdownDivider, BDropdownItem } from "bootstrap-vue-next";
import { notify } from "../notify.js";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import { isLoggedIn } from "../auth-client.js";
import { getKeySignature } from "../util.ts";
import { countIn } from "../count-in.ts";
import { setupSelection } from "../selection.ts";
import LyricsPanel from "../components/LyricsPanel.vue";
import WidgetGrid from "../components/WidgetGrid.vue";
import KeyWidget from "../components/KeyWidget.vue";
import ChordWidget from "../components/ChordWidget.vue";
import LegendWidget from "../components/LegendWidget.vue";
import ChordShapeWidget from "../components/ChordShapeWidget.vue";
import WidgetBar from "../components/WidgetBar.vue";
import IconToggle from "../components/IconToggle.vue";
import DegreeKey from "../components/DegreeKey.vue";
import FretboardWidget from "../components/FretboardWidget.vue";
import SyncBadge from "../components/SyncBadge.vue";
import NextLyricWidget from "../components/NextLyricWidget.vue";
import PartsDialog from "../components/PartsDialog.vue";
import TuningDialog from "../components/TuningDialog.vue";
import { DEGREE_COLORS, OUTSIDE_COLOR, rolesAt } from "../theory/roles.ts";
import { analyzeScore, barSegments } from "../theory/analyze.ts";
import { shiftAnalysis, tuningShift } from "../theory/transpose.ts";
import { normalisePlan, readPartTracks, suggestPlan, trackForBar } from "../theory/parts.ts";
import { attachPartsTrack } from "../theory/composite.ts";
import { keyUsesFlats, mod12, pcName } from "../theory/pitch.ts";
import { STANDARD_TUNING } from "../theory/shapes.ts";
import { noteNamesProfile } from "../note-names.ts";
import { defaultLayout, getWidgetDef, newLayoutItem, placeAndPush, sanitizeLayout, widgetDefs } from "../widgets/registry.ts";

const defaultPageTitle = "It's MyTabs";

const alphaTab = await import("@coderline/alphatab");
const { ScrollMode, StaveProfile } = alphaTab;

// Chord names TabSyncTheory worked out, as opposed to the ones written in the tab (which keep the normal text colour)
const DEDUCED_CHORD_COLOR = "#e8a33d";

const speedActionBuffer = new ActionBuffer(1000);
const syncOffsetYoutubeActionBuffer = new ActionBuffer(200);
const syncOffsetAudioActionBuffer = new ActionBuffer(200);

// Guitar-tone SoundFonts already appended to the synth this session (avoid
// loading the same (possibly large) file more than once).
const loadedGuitarSoundFonts = new Set();

export default defineComponent({
    /**
     * @type {SocketIOClient.Socket}
     */
    socket: null,

    /**
     * @type {alphaTab.AlphaTabApi}
     */
    api: null,

    audioHandler: null,

    alphaTabYoutubeHandler: null,

    youtubePlayer: null,

    components: { FontAwesomeIcon, BDropdownDivider, BDropdownItem, BDropdown, LyricsPanel, WidgetGrid, KeyWidget, ChordWidget, LegendWidget, ChordShapeWidget, WidgetBar, IconToggle, DegreeKey, FretboardWidget, SyncBadge, NextLyricWidget, PartsDialog, TuningDialog },
    emits: ["setFixedHeader"],
    data() {
        return {
            isLoggedIn: false,
            title: "",
            artist: "",
            youtube: {},
            tabID: -1,
            tracks: [],
            showTrackList: false,
            showAudioList: false,
            tab: {},
            playing: false,
            enableCountIn: false,
            enableMetronome: false,
            isCountingIn: false,
            seekDownBeat: null,
            enableBackingTrack: true,
            isLooping: false,
            speed: 100,
            showPracticePanel: false,
            autoProgress: false,
            progressIncrement: 5,
            progressMax: 100,
            progressBaseSpeed: 100,
            loopCount: 0,
            // Drill Dog: loops finished this round, the round's BPM, and the comfort check
            drillLoops: 0,
            drillCheck: null,
            drillSaving: false,
            ready: false,
            selectedTrack: 0,
            soloTrackID: -1,
            muteTrackList: {},
            currentAudio: "synth",
            youtubeList: [],
            audioList: [],
            audio: {},
            // Position (seconds) of the audio recording, for lyric tracking
            mediaTime: 0,
            // Show a note-name tab staff under the tab staff (remembered per song)
            noteNames: false,
            // Chord names above the tab staff, as in standard notation (remembered per song). Numerals are opt-in.
            chordsOnTab: true,
            // The strip of note colours beside the tab
            degreeKey: true,
            chordNumeralsOnTab: false,
            // Key and chord analysis of the whole song, and where playback is (for the Key and Chords widgets)
            analysis: null,
            crossCheckKey: true,
            playPos: { bar: 0, tick: 0 },
            // How notes are coloured on each staff: "chord" (role in the chord), "key" (degree in the
            // key), "string" (one colour per string), or "none". The note staff is the mirror under the tab.
            colorTab: "key",
            colorNotes: "chord",
            // Chord Shapes: the lowest of the three strings the shell voicings use (2 = D-G-B), and whether
            // the shapes follow the song's tuning or standard tuning
            shapeStrings: 2,
            // What the fretboard's dots say: "degree", "note" or "both"
            // One setting for how the guitar's tuning is shown everywhere (see tuningFacts): "sounding" (names and strings as
            // heard), "played" (as a guitarist plays them, a tuned-down guitar looking standard) or "standard" (the same
            // names, with Chord Shapes on a standard neck). Remembered per song.
            tuningView: "played",
            // Parts: which track the tab shows in each bar. mode is "off" (stay on the picked track), "auto" (the
            // suggestion) or "custom" (one of the saved custom parts).
            parts: { mode: "off", customId: null, custom: [] },
            // How many lines the Next Lyric widget shows (1 to 4)
            nextLyricLines: 2,
            partInfo: [],
            partSwitching: false,
            // Index of the whole-song track the plan is drawn on (-1: none made yet), and the plan it was made from
            partsTrack: -1,
            partsKey: "",
            showParts: false,
            showTuningHelp: false,
            // Whether the fretboard shows the CAGED shapes
            fretCaged: localStorage.getItem("fretCaged") !== "off",
            fretLabels: ["degree", "note", "both"].includes(localStorage.getItem("fretLabels")) ? localStorage.getItem("fretLabels") : "degree",
            // How the three shell shapes are ordered: "fret" (lowest first) or "inversion"
            shapeOrder: "fret",
            // Widget positions for this song; empty until loaded
            layout: [],
            // Widgets switched off, with where they were, so switching one back on puts it there
            hiddenItems: [],
            hasSavedLayout: false,
            // Which of the song's two layouts is showing: "learn" or "perform". Remembered between visits.
            layoutMode: localStorage.getItem("layoutMode") === "perform" ? "perform" : "learn",
            scrollMode: ScrollMode.Continuous,
            keySignature: "",
            playbackRange: null,
            savedPlaybackRange: null,
            playbackRangeRestoreTimer: undefined,
            selectionController: null,

            keyEvents: (e) => {
                // Do not handle these tagName, because the only input is sync point, it is weird when play space to test the sync point
                // It will type a space in the input instead of playing the music
                // element.tagName === "INPUT" || element.tagName === "TEXTAREA" || element.isContentEditable

                if (e.code === "Space") {
                    e.preventDefault();
                    this.playPause();
                } else if (e.code === "ArrowLeft") {
                    e.preventDefault();
                    this.moveToBar(-1);
                } else if (e.code === "ArrowRight") {
                    e.preventDefault();
                    this.moveToBar(1);
                } else if (e.code === "ArrowUp") {
                    e.preventDefault();
                    const result = this.playFromHighlightedRange();

                    // Also act as the key S if not highlighted
                    if (!result) {
                        this.playFromFirstBarContainingNotes(-2);
                    }
                } else if (e.code === "KeyS") {
                    e.preventDefault();
                    this.playFromFirstBarContainingNotes(-2);
                }
            },
            setting: {},
            simpleSyncSecond: -1,
            // The sync this page loaded for the audio, to tell whether a different one has been saved since (another window)
            audioBaseline: "",
            toolbarAutoHide: false,
            isInitializingAudio: false, // Flag to prevent sync point clearing during audio init
        };
    },
    computed: {
        // Open strings of the track on screen, lowest first, for chord shapes in the song's own tuning.
        // Null unless it is a six-string instrument.
        songTuning() {
            // The score and the track arrive after the page is built: depend on them so this is worked out again then
            void this.selectedTrack;
            void this.analysis;
            // alphaTab lists the strings highest first; chord charts read lowest first
            const tuning = this.soundingStrings(this.api?.score?.tracks[this.selectedTrack]?.staves[0]);
            return tuning && tuning.length === 6 ? tuning : null;
        },

        // Open strings of the track on screen as MIDI notes, lowest first, for any number of strings; null with no strings.
        // These are the sounding pitches (tuned-down strings are low); see viewTuning for what the widgets get.
        trackTuning() {
            void this.selectedTrack;
            void this.analysis;
            return this.soundingStrings(this.api?.score?.tracks[this.selectedTrack]?.staves[0]);
        },

        // Semitones from the sound to the shapes: how far the guitar is tuned down, less any capo. Taken from the track
        // on screen, or from the first six-string track when that one has no strings (a piano, say). 0 in standard tuning.
        tuningShiftValue() {
            return tuningShift(this.soundingStrings(this.tuningStaff), this.tuningStaff?.capo || 0);
        },

        // The staff the tuning is read from: the track on screen, or the first six-string track when that has no strings
        tuningStaff() {
            void this.selectedTrack;
            void this.analysis;
            const tracks = this.api?.score?.tracks ?? [];
            const stringed = (track) => !track.staves?.[0]?.isPercussion && track.staves?.[0]?.tuning?.length;
            const track = stringed(tracks[this.selectedTrack] ?? {}) ? tracks[this.selectedTrack] : tracks.find((t) => t.staves[0]?.tuning?.length === 6);
            return track?.staves[0] ?? null;
        },

        // Frets the capo covers, when the names are as played: the neck is then drawn from the capo, as the player sees it
        viewCapo() {
            return this.keyView === "shapes" ? this.tuningStaff?.capo || 0 : 0;
        },

        // What can be chosen for this song's tuning. Each view is offered only when it differs from the one before it:
        // "sounding" needs a shift (tuned down or capo), "standard" needs strings that are not standard once the shift is
        // taken out (drop D, DADGAD...). Null when there are no six strings to speak of.
        tuningFacts() {
            const strings = this.songTuning;
            if (!strings) {
                return null;
            }
            const shift = this.tuningShiftValue;
            // A capo is not a change to the strings: with it counted back in, played strings are what the guitar is tuned to
            const capo = this.tuningStaff?.capo || 0;
            const played = strings.map((pitch) => pitch + shift + capo);
            const views = [];
            if (shift !== 0) {
                views.push("sounding");
            }
            views.push("played");
            if (played.some((pitch, i) => pitch !== STANDARD_TUNING[i])) {
                views.push("standard");
            }
            const soundingNames = strings.map((pitch) => pcName(mod12(pitch), false));
            const names = soundingNames.join(" ");
            const capoNote = capo ? `, capo on ${capo}` : "";
            return { views, shift, capo, name: this.tab?.tuning || "", sounding: soundingNames, hint: `${this.tab?.tuning || "Custom tuning"}: ${names} as it sounds, lowest string first${capoNote}` };
        },

        // What the explainer dialog shows about this song
        tuningDialogFacts() {
            return this.tuningFacts ? { ...this.tuningFacts, view: this.activeTuningView } : null;
        },

        // The choice made for this song, or "played" when it does not apply to this tuning
        activeTuningView() {
            return this.tuningFacts?.views.includes(this.tuningView) ? this.tuningView : "played";
        },

        // How keys and chords are named: as played (shapes) or as heard (concert)
        keyView() {
            return this.activeTuningView === "sounding" ? "concert" : "shapes";
        },

        // Whether Chord Shapes use the song's strings or a standard neck
        shapeTuning() {
            return this.activeTuningView === "standard" ? "standard" : "song";
        },

        // The shift in force for the names on screen
        viewShift() {
            return this.keyView === "shapes" ? this.tuningShiftValue : 0;
        },

        // The colours drawn on the strip's toggle
        degreeSwatches() {
            return DEGREE_COLORS.slice(0, 4);
        },

        // Drill Dog: the drill this tab is, or null for a song
        drill() {
            return this.tab?.drill ?? null;
        },

        // Which colouring the strip beside the tab explains: the tab staff's, else the note-name staff's when it is shown
        degreeKeyMode() {
            const colours = ["key", "chord"];
            if (colours.includes(this.colorTab)) {
                return this.colorTab;
            }
            return this.noteNames && colours.includes(this.colorNotes) ? this.colorNotes : null;
        },

        // The suggested plan: worked out from the track names and what each track plays
        partSuggestion() {
            return suggestPlan(this.partInfo);
        },

        // The plan being followed now, or null when the tab stays on the picked track
        activePlan() {
            if (this.parts.mode === "auto") {
                return this.partSuggestion?.plan ?? null;
            }
            if (this.parts.mode === "custom") {
                return this.parts.custom.find((c) => c.id === this.parts.customId)?.plan ?? null;
            }
            return null;
        },

        // The analysis with keys and chords named in the chosen view. Colours always use the sounding analysis.
        viewAnalysis() {
            return this.analysis ? markRaw(shiftAnalysis(this.analysis, this.viewShift)) : null;
        },

        // Open strings as the widgets should see them: in the shapes view a tuned-down guitar looks like standard tuning
        viewTuning() {
            return this.trackTuning ? this.trackTuning.map((pitch) => pitch + this.viewShift + this.viewCapo) : null;
        },
        viewSongTuning() {
            return this.songTuning ? this.songTuning.map((pitch) => pitch + this.viewShift + this.viewCapo) : null;
        },

        // The fretted notes of the track on screen that are sounding at the playback position
        playingFrets() {
            void this.analysis;
            const staff = this.api?.score?.tracks[this.selectedTrack]?.staves[0];
            const bar = staff?.bars[this.playPos.bar];
            if (!bar || !staff.tuning?.length) {
                return [];
            }
            const out = [];
            for (const voice of bar.voices) {
                for (const beat of voice.beats) {
                    if (beat.isRest || this.playPos.tick < beat.playbackStart || this.playPos.tick >= beat.playbackStart + beat.playbackDuration) {
                        continue;
                    }
                    for (const note of beat.notes) {
                        if (note.isStringed) {
                            // alphaTab counts strings from 1 = the lowest; the capo sits under the fret numbers shown
                            // (as played, the capo is the nut: frets count from it)
                            out.push({ string: note.string - 1, fret: note.fret + (staff.capo || 0) - this.viewCapo });
                        }
                    }
                }
            }
            return out;
        },

        // How well the auto-sync did for the recording now playing, when it measured that
        currentSyncAccuracy() {
            if (!this.currentAudio.startsWith("audio-")) {
                return null;
            }
            const filename = this.currentAudio.substring(6);
            return this.audioList.find((a) => a.filename === filename)?.syncAccuracy ?? null;
        },

        animatedCursor() {
            return this.setting.cursor === "animated" || this.setting.scrollMode === ScrollMode.Smooth;
        },

        syncMethod() {
            if (this.currentAudio.startsWith("youtube-")) {
                return this.youtube.syncMethod;
            } else if (this.currentAudio.startsWith("audio-")) {
                return this.audio.syncMethod;
            } else {
                return undefined;
            }
        },
    },

    watch: {
        // The browser tab shows the song while one is open
        "tab.title"() {
            document.title = this.tab.title ? `${this.tab.title}${this.tab.artist ? " - " + this.tab.artist : ""}` : defaultPageTitle;
        },
        // Parts: show the track the plan names for the bar being played
        "playPos.bar"() {
            this.followParts();
        },
        activePlan() {
            this.followParts();
        },
        async simpleSyncSecond(newVal, oldVal) {
            if (!this.api) {
                return;
            }

            // Skip if we're in the middle of initializing audio to prevent clearing sync points
            if (this.isInitializingAudio) {
                console.log("Skipping simpleSyncSecond watcher during audio initialization");
                return;
            }

            let obj;

            if (this.currentAudio.startsWith("youtube-")) {
                if (!this.youtube) {
                    return;
                }
                obj = this.youtube;
            } else if (this.currentAudio.startsWith("audio-")) {
                if (!this.audio) {
                    return;
                }
                obj = this.audio;
            }

            this.pause();

            obj.simpleSync = this.simpleSyncSecond * 1000;

            // Bug? If change to EnabledExternalMedia, andthis.api.updateSettings(), this sync point can not be applied correctly.
            // So it must change to EnabledSynthesizer first, then change to EnabledExternalMedia
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();

            this.simpleSync(obj.simpleSync);

            // Restore
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledExternalMedia;
            this.api.updateSettings();

            // Save
            if (this.currentAudio.startsWith("youtube-")) {
                this.api.player.output.handler = this.alphaTabYoutubeHandler;
                syncOffsetYoutubeActionBuffer.run(() => {
                    if (oldVal !== -1) {
                        this.saveYoutube();
                    }
                });
            } else {
                this.api.player.output.handler = this.audioHandler;
                syncOffsetAudioActionBuffer.run(() => {
                    if (oldVal !== -1) {
                        this.saveAudio();
                    }
                });
            }
        },

        "youtube.simpleSync"() {
            if (!this.api || !this.youtube) {
                return;
            }
            this.simpleSyncSecond = parseFloat((this.youtube.simpleSync / 1000).toFixed(2));
        },

        "audio.simpleSync"() {
            if (!this.api || !this.audio) {
                return;
            }
            this.simpleSyncSecond = parseFloat((this.audio.simpleSync / 1000).toFixed(2));
        },

        playing() {
            if (!this.api) {
                return;
            }

            if (this.playing) {
                this.api.settings.player.scrollMode = this.scrollMode;
                this.api.updateSettings();

                // alphaTab only supports count-in natively for the synthesizer player.
                // For external audio sources, play a custom Web Audio count-in first.
                if (this.enableCountIn && this.needsCustomCountIn()) {
                    this.startExternalCountIn();
                } else {
                    this.api.play();
                }

                requestWakeLock();
            } else {
                countIn.cancel();
                this.isCountingIn = false;
                this.api.pause();
                releaseWakeLock();
            }

            // Hide the cursor when playing
            if (this.setting.cursor === "invisible" || this.setting.cursor === "bar") {
                const cursor = document.querySelector(".at-cursor-beat");
                if (cursor) {
                    if (this.playing) {
                        console.log("Hide cursor");
                        cursor.classList.add("invisible");
                    } else {
                        console.log("Show cursor");
                        cursor.classList.remove("invisible");
                    }
                }
            }

            // Show the bar cursor if enabled
            if (this.setting.cursor === "bar") {
                const barCursor = document.querySelector(".at-cursor-bar");
                if (barCursor) {
                    barCursor.classList.add("enable");
                }
            }
        },

        enableCountIn() {
            if (!this.api) {
                return;
            }
            this.applyCountInVolume();
            this.setConfig("enableCountIn", this.enableCountIn);
        },

        enableMetronome() {
            if (!this.api) {
                return;
            }
            if (this.enableMetronome) {
                this.api.metronomeVolume = 1;
            } else {
                this.api.metronomeVolume = 0;
            }
            this.setConfig("enableMetronome", this.enableMetronome);
        },

        isLooping() {
            if (!this.api) {
                return;
            }
            this.api.isLooping = this.isLooping;
            this.setConfig("isLooping", this.isLooping);
            if (this.drill) {
                this.setConfig("drillLooping", this.isLooping);
            }
        },

        speed(newVal) {
            if (!this.api) {
                return;
            }
            console.log("Speed changed to:", newVal);

            let speed = newVal;

            if (typeof speed !== "number" || isNaN(speed)) {
                speed = 100;
            } else if (speed < 20) {
                speed = 20;
            } else if (speed > 1000) {
                speed = 1000;
            }

            // Rate limit the speed change action
            speedActionBuffer.run(() => {
                this.api.playbackSpeed = parseFloat((speed / 100).toFixed(2));
                this.setConfig("speed", speed);
            });
        },

        autoProgress(enabled) {
            if (enabled) {
                // Base speed = whatever the user is at when they arm the builder.
                this.progressBaseSpeed = Number(this.speed) || 100;
                this.loopCount = 0;
            }
            this.setConfig("autoProgress", this.autoProgress);
        },

        progressIncrement(newVal) {
            this.setConfig("progressIncrement", newVal);
        },

        progressMax(newVal) {
            this.setConfig("progressMax", newVal);
        },

        // Switch Audio Source
        async currentAudio() {
            console.log("Switching audio to:", this.currentAudio);

            if (!this.api) {
                return;
            }

            // alphaTab's native count-in only works on the synthesizer player, so reset
            // its volume here to avoid a silent count-in running on external media.
            this.applyCountInVolume();

            // Save the playback range before switching audio source.
            const range = this.api.playbackRange;
            if (range) {
                this.savedPlaybackRange = { startTick: range.startTick, endTick: range.endTick };
            }

            this.api.player.masterVolume = 1;

            if (this.currentAudio === "synth") {
                await this.initSynth();
            } else if (this.currentAudio === "backingTrack") {
                this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledBackingTrack;
                this.api.updateSettings();
                this.pause();
            } else if (this.currentAudio.startsWith("youtube-")) {
                // Streaming a YouTube video is gone: download its MP3 on the audio page. Play the synthesizer meanwhile.
                this.currentAudio = "synth";
                await this.initSynth();
            } else if (this.currentAudio.startsWith("audio-")) {
                const filename = this.currentAudio.substring(6);
                await this.initAudio(filename);
            } else if (this.currentAudio === "none") {
                // Workaround: alphaTab.PlayerMode.Disabled is not working, so just mute the volume
                this.api.player.masterVolume = 0;
                this.pause();
            } else {
                // Unknown audio source, fallback to synth
                await this.initSynth();
                notify({
                    type: "error",
                    title: "Error",
                    text: "Unknown audio source, fallback to synth.",
                });
                return;
            }

            this.setConfig("audio", this.currentAudio);
        },
    },

    // Mounted
    async mounted() {
        this.isLoggedIn = await isLoggedIn();
        this.setting = getSetting();
        this.toolbarHidden = this.setting.toolbarAutoHide;
        this.tabID = this.$route.params.id;
            this.noteNames = this.getConfig("noteNames", false);
            this.chordsOnTab = this.getConfig("chordsOnTab", true);
            this.degreeKey = this.getConfig("degreeKey", true);
            this.chordNumeralsOnTab = this.getConfig("chordNumeralsOnTab", false);
            // Songs saved before the one tuning setting remember only whether Chord Shapes used a standard neck
            this.tuningView = this.getConfig("tuningView", null) ?? (this.getConfig("shapeTuning", null) === "standard" ? "standard" : "played");
            try {
                if (localStorage.getItem("shapeOrder") === "inversion") {
                    this.shapeOrder = "inversion";
                }
                const strings = Number(localStorage.getItem("shapeStrings"));
                if (Number.isInteger(strings) && strings >= 0 && strings <= 3 && localStorage.getItem("shapeStrings") !== null) {
                    this.shapeStrings = strings;
                }
            } catch (e) {
                // keep D-G-B
            }
            this.crossCheckKey = this.getConfig("crossCheckKey", true);
            try {
                const lines = Number(localStorage.getItem("nextLyricLines"));
                if (Number.isInteger(lines) && lines >= 1 && lines <= 4) {
                    this.nextLyricLines = lines;
                }
            } catch (e) {
                // keep two
            }
            this.parts = { mode: "off", customId: null, custom: [], ...this.getConfig("parts", {}) };
            try {
                const saved = JSON.parse(localStorage.getItem("noteColorModes") ?? "{}");
                this.colorTab = saved.tab ?? this.colorTab;
                this.colorNotes = saved.notes ?? this.colorNotes;
            } catch (e) {
                // keep the defaults
            }
        const urlParams = new URLSearchParams(window.location.search);

        try {
            // Override trackID if provided in URL
            const trackParam = urlParams.get("track");
            if (trackParam) {
                const id = parseInt(trackParam);
                if (!isNaN(id)) {
                    this.setConfig("trackID", id);
                }
            }

            // Override audio source if provided in URL
            const audioParam = urlParams.get("audio");
            if (audioParam) {
                this.setConfig("audio", audioParam);
            }

            const trackID = this.getConfig("trackID", -1);

            // Load the AlphaTab
            await this.load(trackID);

            window.addEventListener("keydown", this.keyEvents);
            document.addEventListener("visibilitychange", this.checkSyncCurrent);

            // Close open lists when clicking outside
            this._onDocumentClick = (e) => {
                try {
                    // Track list
                    if (this.showTrackList) {
                        const sel = this.$refs.trackSelector;
                        const list = this.$refs.trackList;
                        if (!sel.contains(e.target) && !list.contains(e.target)) {
                            this.showTrackList = false;
                        }
                    }

                    // Audio list
                    if (this.showAudioList) {
                        const sel = this.$refs.audioSelector;
                        const list = this.$refs.audioList;
                        if (!sel.contains(e.target) && !list.contains(e.target)) {
                            this.showAudioList = false;
                        }
                    }
                } catch (err) {
                    console.error(err);
                }
            };
            window.addEventListener("click", this._onDocumentClick);
        } catch (e) {
            notify({
                type: "error",
                title: "Error",
                text: e.message,
            });
        }

        await this.initSocketIO();

        console.log("Mounted");
    },
    beforeUnmount() {
        console.log("Before unmount");
        this.destroyContainer();
        window.removeEventListener("keydown", this.keyEvents);
        document.removeEventListener("visibilitychange", this.checkSyncCurrent);
        document.title = defaultPageTitle;

        if (this._onDocumentClick) {
            window.removeEventListener("click", this._onDocumentClick);
            this._onDocumentClick = undefined;
        }

        this.socket.disconnect();
    },
    methods: {
        async load(trackID) {
            if (this.api) {
                this.destroyContainer();
            }

            const res = await fetch(baseURL + `/api/tab/${this.tabID}`, {
                credentials: "include",
            });

            try {
                await checkFetch(res);
            } catch (e) {
                if (e.message === "Not logged in") {
                    this.$router.push("/login");
                    return;
                } else {
                    throw e;
                }
            }

            const data = await res.json();
            if (data.tab) {
                this.tab = data.tab;
                this.youtubeList = data.youtubeList;
                this.audioList = data.audioList;
            }

            const tempToken = await this.getTempToken();

            // The score container only exists once the grid has rendered
            await this.loadLayout();
            await this.$nextTick();

            // Requested trackID may be invalid, so we need to get the actual trackID used
            trackID = await this.initContainer(tempToken, trackID);

            this.setConfig("trackID", trackID);

            // A fresh Songsterr import downloads + syncs its audio in the
            // background; wait for it and switch to it automatically.
            if (data.tab?.songsterrSyncPending) {
                this.pollForSongsterrAudio();
            }
        },

        async pollForSongsterrAudio() {
            for (let attempt = 0; attempt < 45; attempt++) {
                await new Promise((resolve) => setTimeout(resolve, 4000));
                try {
                    const res = await fetch(baseURL + `/api/tab/${this.tabID}`, {
                        credentials: "include",
                    });
                    if (!res.ok) {
                        continue;
                    }
                    const data = await res.json();
                    if (data.tab?.songsterrSyncPending) {
                        continue;
                    }
                    this.audioList = data.audioList || [];
                    this.youtubeList = data.youtubeList || [];
                    if (this.audioList.length) {
                        notify({
                            text: "Songsterr audio downloaded and synced exactly.",
                            type: "success",
                        });
                        if (this.api && this.ready) {
                            this.audioFile(this.audioList[this.audioList.length - 1].filename);
                        }
                    }
                    return;
                } catch {
                    // Transient errors while the download runs; keep waiting.
                }
            }
        },

        countIn() {
            this.enableCountIn = !this.enableCountIn;
        },

        metronome() {
            this.enableMetronome = !this.enableMetronome;
        },

        loop() {
            this.isLooping = !this.isLooping;
        },

        playPause() {
            if (!this.api || !this.ready) {
                return;
            }

            this.playing = !this.playing;
        },

        // Drill Dog: a drill plays on the synth, looping, with the metronome and a count-in, at the BPM reached so far
        setupDrill() {
            this.drillLoops = 0;
            this.drillCheck = null;
            if (!this.drill) {
                return;
            }
            // A drill is one pass by default; Loop turns on the repeated round, and is remembered for the drill
            this.isLooping = this.getConfig("drillLooping", false);
            this.enableCountIn = true;
            this.enableMetronome = true;
            this.autoProgress = false;
            this.speed = this.drill.bpm;
        },

        // The BPM to play at: the drill file is written at 100 BPM, so Speed % is the BPM
        nudgeBpm(delta) {
            this.speed = Math.min(300, Math.max(20, (Number(this.speed) || this.drill.bpm) + delta));
            this.drillLoops = 0;
        },

        // The last loop is done: stop, back to the start, and ask how it felt
        finishDrillRound() {
            this.drillCheck = { bpm: Number(this.speed) || this.drill.bpm, saved: null };
            this.playing = false;
            if (this.api) {
                // Stop alphaTab restarting the loop under the box, then park at the start once it has settled
                this.api.isLooping = false;
                this.api.pause();
                setTimeout(() => {
                    if (this.api && this.drillCheck) {
                        this.api.pause();
                        this.api.tickPosition = 0;
                    }
                }, 0);
            }
        },

        // Back to looping for the next round
        resumeDrillLooping() {
            this.drillCheck = null;
            this.drillLoops = 0;
            if (this.api) {
                this.api.isLooping = this.isLooping;
            }
        },

        // Close the box without rating the round
        drillSkip() {
            this.resumeDrillLooping();
        },

        async answerDrill(verdict) {
            if (!this.drillCheck || this.drillSaving) {
                return;
            }
            this.drillSaving = true;
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/drill/result`, {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ bpm: this.drillCheck.bpm, verdict }),
                });
                const data = await res.json();
                if (!data.ok) {
                    throw new Error(data.msg || "Could not save that");
                }
                this.tab.drill = { ...this.tab.drill, bpm: data.bpm, plays: this.tab.drill.plays + 1, lastVerdict: verdict };
                this.drillCheck = { ...this.drillCheck, saved: data.bpm, verdict };
            } catch (e) {
                notify({ text: e.message, type: "error" });
            } finally {
                this.drillSaving = false;
            }
        },

        // After the check: go again at the saved BPM, or on to another drill
        drillAgain() {
            this.resumeDrillLooping();
            this.speed = this.tab.drill.bpm;
        },

        async nextDrill() {
            try {
                const res = await fetch(baseURL + "/api/drills/pick", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ excludeId: String(this.tabID) }),
                });
                const data = await res.json();
                if (!data.ok) {
                    throw new Error(data.msg || "No drill to pick");
                }
                try {
                    localStorage.setItem("drillDogLast", String(data.id));
                } catch (e) {
                    // not remembered
                }
                this.$router.push(`/tab/${data.id}`);
            } catch (e) {
                notify({ text: e.message, type: "error" });
            }
        },

        // Transport: back to the start (of the highlighted range, if there is one), and bar by bar
        restartSong() {
            this.drillLoops = 0;
            if (!this.api || !this.ready) {
                return;
            }
            const range = this.api.playbackRange;
            this.seekToTick(range ? range.startTick : 0);
            if (this.playing) {
                this.startPlayback();
            }
        },

        // A bar back: to the start of this bar, or the one before when already near its start
        rewindBar() {
            const masterBars = this.api?.score?.masterBars;
            if (!masterBars?.length || !this.ready) {
                return;
            }
            const { bar, tick } = this.playPos;
            const nearStart = tick < masterBars[bar].calculateDuration() / 8;
            this.seekToTick(masterBars[nearStart ? Math.max(0, bar - 1) : bar].start);
        },

        forwardBar() {
            const masterBars = this.api?.score?.masterBars;
            if (!masterBars?.length || !this.ready) {
                return;
            }
            this.seekToTick(masterBars[Math.min(masterBars.length - 1, this.playPos.bar + 1)].start);
        },

        play() {
            if (!this.api || !this.ready) {
                return;
            }
            this.playing = true;
        },

        pause() {
            if (!this.api || !this.ready) {
                return;
            }
            this.playing = false;
        },

        /**
         * Start (or restart) playback.
         *
         * The `playing` watcher only reacts to state changes, so restarting while
         * already playing (e.g. the "Restart" button) would never re-run the
         * count-in. When count-in is enabled, stop first and count in again.
         */
        startPlayback() {
            if (this.playing && this.enableCountIn) {
                this.api.pause();

                if (this.needsCustomCountIn()) {
                    this.startExternalCountIn();
                } else {
                    // alphaTab runs its native count-in when play() is called from a paused state
                    this.api.play();
                }
            } else {
                this.play();
            }
        },

        /**
         * Restart a loop iteration after the count-in.
         *
         * Order matters. Seeking and then pausing mid-seek leaves Chrome's
         * <audio> element permanently stuck (`seeking` never clears and
         * `currentTime` freezes), so playback appears to loop a couple of times
         * and then silently dies. Pause first, let the seek settle, then seek
         * back to the range start and count in.
         */
        async restartLoopWithCountIn() {
            if (!this.api) {
                return;
            }

            const range = this.api.playbackRange;
            const startTick = range ? range.startTick : 0;

            // Keep the audio element's `pause` event from clearing `playing`
            // while we wait for the seek to settle.
            this.isCountingIn = true;
            this.api.pause();
            await this.waitForAudioSeekToSettle();

            if (!this.api || !this.isLooping) {
                this.isCountingIn = false;
                return;
            }

            this.api.tickPosition = startTick;
            await this.waitForAudioSeekToSettle();

            if (!this.api || !this.isLooping) {
                this.isCountingIn = false;
                return;
            }

            if (this.needsCustomCountIn()) {
                this.startExternalCountIn();
            } else {
                this.isCountingIn = false;
                // alphaTab runs its native count-in when play() is called from
                // a paused state.
                this.api.play();
            }
        },

        /**
         * Wait for the shared <audio> element to finish a pending seek. Only
         * plain audio files use that element; the synth, backing track and
         * YouTube have their own players.
         */
        waitForAudioSeekToSettle(timeoutMs = 600) {
            if (!this.currentAudio.startsWith("audio-")) {
                return Promise.resolve();
            }
            const audio = this.$refs.audioPlayer;
            if (!audio || !audio.seeking) {
                return Promise.resolve();
            }
            return new Promise((resolve) => {
                let settled = false;
                const done = () => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    audio.removeEventListener("seeked", done);
                    resolve();
                };
                audio.addEventListener("seeked", done, { once: true });
                setTimeout(done, timeoutMs);
            });
        },

        /**
         * Play from the beginning of highlighted range
         * Do nothing if no bar is highlighted
         */
        playFromHighlightedRange() {
            if (!this.api || !this.ready) {
                return;
            }

            const playbackRange = this.api.playbackRange;
            if (!playbackRange) {
                return false;
            }

            this.api.tickPosition = playbackRange.startTick;
            this.startPlayback();
            return true;
        },

        /**
         * A stable identifier for a beat, used to tell a plain click on a beat
         * from a drag-selection. Different model instances can represent the
         * same logical beat (e.g. multiple voices), so compare bar + beat + tick.
         * @param beat The beat from a beatMouseDown/beatMouseUp event
         * @returns {string | null}
         */
        getBeatKey(beat) {
            const modelBeat = beat ? beat.beat ?? beat : null;
            const bar = modelBeat && modelBeat.voice ? modelBeat.voice.bar : null;
            if (!bar) {
                return null;
            }
            return `${bar.index}:${modelBeat.index}:${modelBeat.absolutePlaybackStart}`;
        },

        /**
         * Whether the current audio source needs our custom Web Audio count-in.
         * alphaTab only implements count-in natively for the synthesizer player,
         * for external media the count-in is silent and playback starts instantly.
         * @returns {boolean}
         */
        needsCustomCountIn() {
            return (
                // A drill counts in on the Web Audio clock: every beat lands, where alphaTab's own can lose the first
                !!this.drill ||
                this.currentAudio.startsWith("audio-") ||
                this.currentAudio.startsWith("youtube-") ||
                this.currentAudio === "backingTrack"
            );
        },

        /**
         * Apply the alphaTab count-in volume according to the current settings.
         * Native count-in is only enabled on the synthesizer player, so external
         * media doesn't trigger alphaTab's silent count-in.
         */
        applyCountInVolume() {
            if (!this.api) {
                return;
            }
            this.api.countInVolume = this.enableCountIn && this.currentAudio === "synth" && !this.drill ? 1 : 0;
        },

        /**
         * Get the tempo and time signature at the current playback position,
         * adjusted for the playback speed, to time the count-in beats.
         * @returns {{ bpm: number, beats: number }}
         */
        getCountInInfo() {
            const masterBars = this.api.score.masterBars;
            const tick = this.api.tickPosition ?? 0;

            let bar = masterBars[0];
            for (const masterBar of masterBars) {
                if (masterBar.start <= tick) {
                    bar = masterBar;
                } else {
                    break;
                }
            }

            let bpm = 120;
            if (bar.tempoAutomations && bar.tempoAutomations.length > 0 && bar.tempoAutomations[0].value) {
                bpm = bar.tempoAutomations[0].value;
            }

            const beats = bar.timeSignatureNumerator ?? 4;
            const playbackSpeed = this.api.playbackSpeed ?? 1;
            return { bpm: bpm * playbackSpeed, beats };
        },

        /**
         * Play a count-in (one bar of metronome beats) via the Web Audio API,
         * then start the actual playback. Used for external audio sources where
         * alphaTab does not support count-in.
         */
        startExternalCountIn() {
            countIn.cancel();
            this.isCountingIn = true;

            const { bpm, beats } = this.getCountInInfo();
            countIn.start({
                bpm,
                beats,
                onFinished: () => {
                    this.isCountingIn = false;
                    if (this.playing) {
                        this.api.play();
                    }
                },
            });
        },

        /**
         * Restore the playback range that was saved before switching audio source.
         */
        restorePlaybackRange() {
            if (!this.savedPlaybackRange || !this.api) {
                return;
            }
            const range = this.savedPlaybackRange;
            this.api.playbackRange = range;

            clearTimeout(this.playbackRangeRestoreTimer);
            this.playbackRangeRestoreTimer = setTimeout(() => {
                this.savedPlaybackRange = null;
                this.playbackRangeRestoreTimer = undefined;
            }, 1500);
        },

        /**
         * If a playback range is highlighted, move the cursor to its start.
         * Switching audio sources re-creates the player / external element at
         * position 0, which drags the cursor back to the first bar.
         */
        seekToHighlightedRangeStart() {
            const range = this.api?.playbackRange;
            if (range) {
                this.api.tickPosition = range.startTick;
            }
        },

        /**
         * Play from the first bar containing notes in the current track
         * If offset is provided, play from the first bar containing notes after the offset bar
         */
        playFromFirstBarContainingNotes(offset = 0) {
            if (!this.api || !this.ready) {
                return;
            }

            // Find the first bar containing notes in the current track
            const track = this.api.score.tracks[this.selectedTrack];

            let targetBar = null;

            // Check the first staff only
            for (let i = 0; i < track.staves[0].bars.length; i++) {
                const bar = track.staves[0].bars[i];

                // See if bar contains any notes by scanning voices -> beats -> notes
                let hasNotes = false;
                if (bar && bar.voices) {
                    for (const voice of bar.voices) {
                        if (!voice || !voice.beats) continue;
                        for (const beat of voice.beats) {
                            if (beat && beat.notes && beat.notes.length > 0) {
                                hasNotes = true;
                                break;
                            }
                        }
                        if (hasNotes) break;
                    }
                }

                // Apply offset
                if (hasNotes) {
                    const bars = track.staves[0].bars;
                    // clamp target index between 0 and last bar index
                    const targetIndex = Math.max(0, Math.min(i + offset, bars.length - 1));
                    targetBar = bars[targetIndex];
                    break;
                }
            }

            if (targetBar) {
                const firstBeat = targetBar.voices[0].beats[0];
                api.tickPosition = firstBeat.absoluteDisplayStart;
            }

            this.startPlayback();
        },

        getFileURL(tempToken) {
            return baseURL + `/api/tab/${this.tabID}/file?tempToken=${tempToken}`;
        },

        async getTempToken() {
            const fileURL = baseURL + `/api/tab/${this.tabID}/temp-token`;

            // fetch the file as array buffer
            const response = await fetch(fileURL, {
                credentials: "include",
            });

            if (!response.ok) {
                throw new Error("Failed to get get temp token");
            }
            return (await response.json()).token;
        },

        /**
         * @param tempToken
         * @param trackID
         * @returns {Promise<number>} The actual trackID used
         */
        initContainer(tempToken, trackID) {
            return new Promise((resolve, reject) => {
                if (this.api) {
                    this.destroyContainer();
                }

                if (!(this.$refs.bassTabContainer instanceof HTMLElement)) {
                    reject(new Error("Container element not found"));
                }

                let displayResources = {
                    tablatureFont: "bold 14px Arial",
                    barNumberColor: "#6D6D6D",
                };

                if (this.setting.scoreColor === "dark") {
                    displayResources = {
                        ...displayResources,
                        staffLineColor: "#6D6D6D",
                        barSeparatorColor: "#6D6D6D",
                        mainGlyphColor: "#A4A4A4",
                        secondaryGlyphColor: "#A4A4A4",
                        scoreInfoColor: "#A3A3A3",
                        barNumberColor: "#6D6D6D",
                    };
                }

                let layoutMode = undefined;

                if (this.setting.scoreStyle === "horizontal-tab") {
                    layoutMode = alphaTab.LayoutMode.Horizontal;
                    this.$emit("setFixedHeader", true);
                }

                this.api = new alphaTab.AlphaTabApi(this.$refs.bassTabContainer, {
                    notation: {
                        // Hide tab rhythm when the score staff is visible (Tab + Score)
                        rhythmMode: alphaTab.TabRhythmMode.Automatic,
                        elements: {
                            scoreTitle: false,
                            scoreSubTitle: false,
                            scoreArtist: false,
                            scoreAlbum: false,
                            scoreWords: false,
                            scoreMusic: false,
                            scoreWordsAndMusic: false,
                            scoreCopyright: false,
                        },
                    },
                    core: {
                        file: this.getFileURL(tempToken),
                        //tracks: [trackID],
                        fontDirectory: "/font/",
                        engine: "html5",
                    },
                    player: {
                        enablePlayer: true,

                        // Always enable, so we can navigate to any position
                        enableCursor: true,
                        enableAnimatedBeatCursor: this.animatedCursor,
                        enableUserInteraction: true,
                        soundFont: "/soundfont/sonivox.sf2",
                        // Avoid initial scroll jump in scroll mode, which make it unable to see the title
                        scrollMode: ScrollMode.Off,
                        // The tab scrolls inside its widget, not the page
                        scrollElement: this.$refs.tabScroll,
                        scrollOffsetY: -50,
                        playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
                    },
                    display: {
                        staveProfile: this.getStaveProfile(),
                        resources: displayResources,
                        layoutMode,
                        scale: this.setting.scale,
                    },
                });

                // Exposing api to window for debugging
                window.api = this.api;

                // Apply the optional metal-guitar SoundFont / program remap as
                // soon as the score is loaded (before the synth builds its MIDI).
                this.api.scoreLoaded.on((score) => {
                    this.applyGuitarTone(score);
                });

                // Surface soundfont load failures (e.g. a bad/missing .sf2).
                this.api.soundFontLoadFailed?.on?.((e) => {
                    notify({
                        text: "Failed to load soundfont: " + (e?.message ?? e),
                        type: "error",
                    });
                });

                // Custom selection handles + "click keeps the selection" behavior
                this.selectionController = setupSelection(this.$refs.bassTabContainer, this.api);

                // Used for showing/hiding the "Restart" button
                // Where playback is, for the widgets that follow along
                // Playback position. Beat events say which bar it is when something plays; the player's own position
                // (continuous) says how far through the bar we are, and carries on into the next bar by itself, so
                // the widgets that follow along are not held up by a part that rests for a bar.
                this.api.playedBeatChanged.on((beat) => {
                    const bar = beat.voice.bar.index;
                    // While playing, the player's own position is the only reliable clock for how far into the bar we
                    // are: a beat event can name a note that has not been reached yet, and using its offset made the
                    // widgets leap ahead for a frame. So take the player's tick, or the start of the bar until it
                    // reports one. When not playing (the cursor was moved by clicking the score) the beat is the answer.
                    const playing = this.api.playerState === 1;
                    const fromPlayer = this.tickInBar(bar, this.lastPlayerTick);
                    const tick = playing ? (fromPlayer ?? (bar === this.playPos.bar ? this.playPos.tick : 0)) : beat.playbackStart;
                    this.playPos = { bar, tick };
                });

                this.api.playerPositionChanged.on((e) => {
                    this.lastPlayerTick = e.currentTick;
                    let bar = this.playPos.bar;
                    // Normally still in the same bar; if the music has run on, follow it. (A repeat jumps back
                    // instead, and the beat events pick that up.)
                    for (let step = 0; step < 4 && this.api.score?.masterBars[bar]; step++, bar++) {
                        const tick = this.tickInBar(bar, e.currentTick);
                        if (tick !== null) {
                            this.playPos = { bar, tick };
                            return;
                        }
                    }
                });

                this.api.playbackRangeChanged.on(() => {
                    this.playbackRange = this.api.playbackRange;
                });

                // Restore the saved playback range once the new player is ready.
                // A source switch also resets the cursor to the first bar, so
                // put it back at the highlighted range start as well. Only do
                // this right after a source switch (while the range is saved),
                // and on a later tick once the re-initialized player settles.
                this.api.playerReady.on(() => {
                    this.restorePlaybackRange();
                    if (this.savedPlaybackRange) {
                        setTimeout(() => this.seekToHighlightedRangeStart(), 0);
                    }
                });

                // Clicking on the score seeks. When already playing with count-in
                // enabled, restart from the clicked beat with a count-in.
                this.api.beatMouseDown.on((beat) => {
                    this.seekDownBeat = this.getBeatKey(beat);
                });
                this.api.beatMouseUp.on((beat) => {
                    const downKey = this.seekDownBeat;
                    this.seekDownBeat = null;

                    // Only a plain click (same beat down/up), not a drag-selection
                    if (!downKey || downKey !== this.getBeatKey(beat)) {
                        return;
                    }

                    // When a range is selected, only clicks inside it count
                    if (this.selectionController && !this.selectionController.isWithinSelection(beat)) {
                        return;
                    }

                    if (this.playing && this.enableCountIn) {
                        this.startPlayback();
                    }
                });

                // iOS 16.4+: Enable audio playback even when silent switch is ON
                if ("audioSession" in navigator) {
                    try {
                        navigator.audioSession.type = "playback";
                    } catch (error) {
                        console.error("Failed to set navigator.audioSession.type to 'playback':", error);
                    }
                }

                // Score Loaded
                this.api.scoreLoaded.on(async (score) => {
                    console.log("Score loaded");

                    // The analysis comes first: the colours are worked out from it
                    this.runAnalysis(score);
                    this.applyColors(score);
                    this.applyChordOverlay(score);

                    // Track
                    // -1: never picked; auto-select the preferred instrument track
                    if (trackID === -1) {
                        trackID = findPreferredTrack(score.tracks, this.setting.preferredInstrument)?.index ?? 0;
                    }
                    if (trackID < 0 || trackID >= score.tracks.length) {
                        trackID = 0;
                    }

                    this.selectedTrack = trackID;

                    if (this.isDrum()) {
                        this.api.settings.display.staveProfile = StaveProfile.ScoreTab;
                    } else {
                        // This will break drum score
                        this.overrideHiddenStaves(score);
                    }

                    this.api.renderTracks([this.api.score.tracks[trackID]]);

                    // Always show tempo automation on the master bar
                    if (api.score.masterBars.length > 0 && api.score.masterBars[0].tempoAutomations.length > 0) {
                        api.score.masterBars[0].tempoAutomations[0].isVisible = true;
                    }

                    // Get key signature
                    const firstBar = this.api.score.tracks[trackID].staves[0].bars[0];
                    this.keySignature = getKeySignature(firstBar);

                    // Set Audio source
                    this.currentAudio = this.getConfig("audio", "synth");

                    // Metronome
                    this.enableMetronome = this.getConfig("enableMetronome", false);

                    // Count in
                    this.enableCountIn = this.getConfig("enableCountIn", false);

                    // Looping
                    this.isLooping = this.getConfig("isLooping", false);

                    // Speed
                    this.speed = 100;
                    this.speed = this.getConfig("speed", 100);

                    // Practice mode (progressive speed builder)
                    this.autoProgress = this.getConfig("autoProgress", false);
                    this.progressIncrement = this.getConfig("progressIncrement", 5);
                    this.progressMax = this.getConfig("progressMax", 100);
                    this.progressBaseSpeed = Number(this.speed) || 100;
                    this.loopCount = 0;
                    this.setupDrill();

                    // Scroll Mode
                    // Force Smooth from horizontal tab
                    if (this.setting.scoreStyle === "horizontal-tab") {
                        this.scrollMode = ScrollMode.Smooth;
                    } else {
                        this.scrollMode = this.setting.scrollMode;
                    }

                    this.tracks = [];

                    // List all tracks
                    score.tracks.forEach((track) => {
                        let name = (track.name ?? "").trim();
                        if (!name) {
                            name = (track.shortName ?? "").trim();
                        }
                        if (!name) {
                            name = getInstrumentName(track.playbackInfo.program);
                        }
                        this.tracks.push({
                            id: track.index,
                            name,
                            program: track.playbackInfo.program,
                        });
                    });

                    // A new score has no whole-song parts track yet
                    this.partsTrack = -1;
                    this.partsKey = "";
                    this.selectedTrack = trackID;
                    this.partInfo = markRaw(readPartTracks(score, this.tracks.map((t) => t.name)));

                    this.enableBackingTrack = this.hasBackingTrack();

                    this.ready = true;
                    this.followParts();
                    resolve(trackID);
                });

                this.api.playerFinished.on(() => {
                    // Drill Dog: the round ends after its set number of loops
                    if (this.drill) {
                        // One pass is a round; with Loop on, a round is the drill's set number of loops
                        this.drillLoops += 1;
                        if (!this.isLooping || this.drillLoops >= this.drill.loops) {
                            this.finishDrillRound();
                        }
                        // The loops in between run on alphaTab's own seamless loop: no pause, no second count-in
                        return;
                    }
                    if (!this.isLooping) {
                        this.playing = false;
                        return;
                    }
                    // One loop iteration completed: advance the speed builder.
                    this.loopCount += 1;
                    if (this.autoProgress) {
                        this.speed = Math.min(
                            this.progressMax,
                            (Number(this.speed) || 100) + this.progressIncrement,
                        );
                    }
                    if (this.enableCountIn) {
                        // Looping a highlighted range wraps back to its start and
                        // keeps playing; count in again before the next iteration.
                        this.restartLoopWithCountIn();
                    }
                });
            });
        },

        destroyContainer() {
            this.api?.destroy();
            this.api = undefined;

            // Remove custom selection handles + restore alphaTab's default method
            this.selectionController?.clear();
            this.selectionController = null;

            // Reset states
            this.ready = false;
            this.playing = false;
            this.currentAudio = "synth";
            this.enableMetronome = false;
            this.enableCountIn = false;
            this.isLooping = false;
            this.speed = 100;
            this.scrollMode = ScrollMode.Continuous;
            this.soloTrackID = -1;
            this.youtube = {};
            this.simpleSyncSecond = -1;
            this.muteTrackList = {};
            this.playbackRange = null;
            this.savedPlaybackRange = null;
            clearTimeout(this.playbackRangeRestoreTimer);
            this.playbackRangeRestoreTimer = undefined;
            countIn.cancel();
            this.isCountingIn = false;
            this.seekDownBeat = null;
        },

        /**
         * Optionally load a user-supplied guitar SoundFont and re-point
         * distorted/overdriven guitar tracks at the chosen program, so a
         * realistic metal-guitar patch is used without changing the built-in
         * soundfont for other instruments.
         */
        applyGuitarTone(score) {
            const soundFont = (this.setting.guitarSoundFont || "").trim();
            if (!soundFont) {
                return;
            }

            // Append the extra soundfont once per session. alphaTab resolves the
            // most recently loaded preset first, so its guitars win.
            const url = baseURL + "/api/soundfonts/" + encodeURIComponent(soundFont);
            if (!loadedGuitarSoundFonts.has(url)) {
                loadedGuitarSoundFonts.add(url);
                this.api.loadSoundFont(url, true);
            }

            // 29 = Overdriven Guitar, 30 = Distortion Guitar (0-based GM).
            // Only these are remapped so clean/other guitar tones are preserved.
            const program = this.setting.guitarProgram ?? 30;
            const tracks = score?.tracks ?? [];
            for (const track of tracks) {
                const current = track.playbackInfo?.program;
                if (current === 29 || current === 30) {
                    track.playbackInfo.program = program;
                }
            }
        },

        simpleSync(offset) {
            // Apply sync points
            const syncPoints = [
                { "barIndex": 0, "barOccurence": 0, "barPosition": 0, "millisecondOffset": offset },
            ];
            this.api.score.applyFlatSyncPoints(syncPoints);
        },

        advancedSync(syncPointsText) {
            const syncPoints = convertAlphaTexSyncPoint(syncPointsText);
            this.api.score.applyFlatSyncPoints(syncPoints);
            console.log("Applying advanced sync points:", syncPoints);
        },

        // Style the score with custom colors
        /**
         * Colour every note. The tab staff and the note-name staff under it have separate colour
         * slots, so each can use its own scheme (this.colorTab / this.colorNotes).
         */
        applyColors(score) {
            const Color = alphaTab.model.Color;
            const colors = new Map();
            const color = (hex) => {
                if (!colors.has(hex)) {
                    colors.set(hex, Color.fromJson(hex));
                }
                return colors.get(hex);
            };

            let stringColors = {
                1: "#bf3732",
                2: this.setting.scoreColor === "light" ? "#b5a33a" : "#fff800",
                3: "#0080ff",
                4: "#e07b39",
                5: "#2A8E08",
                6: "#A349A4",
            };

            // The flat/sharp mark is carried to the drawing code in the alpha of a spare colour slot
            // (see vite-plugin-tab-note-names.ts): 1 flat, 2 sharp, 3 double flat
            const marks = [null, new Color(0, 0, 0, 1), new Color(0, 0, 0, 2), new Color(0, 0, 0, 3)];

            // What a scheme gives a note: { hex, alt } (alt = flat/sharp against the major-scale degree),
            // or null for "leave it uncoloured"
            const colorFor = (scheme, note, bar, beat) => {
                if (scheme === "string") {
                    return this.setting.noteColor === "none" ? null : { hex: stringColors[note.string], alt: 0 };
                }
                if (!this.analysis || (scheme !== "key" && scheme !== "chord")) {
                    return null;
                }
                const pc = ((note.realValue % 12) + 12) % 12;
                const roles = rolesAt(this.analysis, bar.index, beat.playbackStart, pc);
                if (scheme === "key") {
                    return roles.key ? { hex: DEGREE_COLORS[roles.key - 1], alt: roles.keyAlteration } : { hex: OUTSIDE_COLOR, alt: 0 };
                }
                // Chord role. With no chord to judge against (a rest in every part) leave it alone.
                if (!roles.hasChord) {
                    return null;
                }
                return roles.chord ? { hex: DEGREE_COLORS[roles.chord - 1], alt: roles.chordAlteration } : { hex: OUTSIDE_COLOR, alt: 0 };
            };

            for (const track of score.tracks) {
                for (const staff of track.staves) {
                    // Coloring 5string bass line for louis-bass-v
                    if (this.setting.noteColor === "louis-bass-v" && staff.stringTuning.tunings.length === 5) {
                        stringColors = { 1: "#b1da68", 2: "#bf3732", 3: "#fff800", 4: "#0080ff", 5: "#e07b39" };
                    }

                    for (const bar of staff.bars) {
                        for (const voice of bar.voices) {
                            for (const beat of voice.beats) {
                                for (const note of beat.notes) {
                                    note.style = new alphaTab.model.NoteStyle();
                                    const onTab = colorFor(this.colorTab, note, bar, beat);
                                    if (onTab) {
                                        note.style.colors.set(alphaTab.model.NoteSubElement.GuitarTabFretNumber, color(onTab.hex));
                                        if (onTab.alt) {
                                            note.style.colors.set(alphaTab.model.NoteSubElement.NumberedAccidentals, marks[onTab.alt]);
                                        }
                                    }
                                    // The note-name staff reads its own slots (see vite-plugin-tab-note-names.ts)
                                    const onNames = colorFor(this.colorNotes, note, bar, beat);
                                    if (onNames) {
                                        note.style.colors.set(alphaTab.model.NoteSubElement.NumberedNumber, color(onNames.hex));
                                        if (onNames.alt) {
                                            note.style.colors.set(alphaTab.model.NoteSubElement.NumberedEffects, marks[onNames.alt]);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },

        // Re-colour the score on screen after the analysis or the colour schemes change
        refreshColors() {
            const score = this.api?.score;
            if (!score) {
                return;
            }
            this.applyColors(score);
            this.applyChordOverlay(score);
            this.api.renderTracks([score.tracks[this.selectedTrack]]);
        },

        /**
         * Chord names above the tab staff, drawn by alphaTab itself: each chord change becomes an
         * alphaTab chord (just the name, no fretboard diagram) on the beat where it starts.
         * Ours are told apart from any chords stored in the file by their "tt:" id, and drawn in DEDUCED_CHORD_COLOR
         * so it is clear which names were worked out and which the tab itself prescribes.
         */
        applyChordOverlay(score) {
            const prefix = "tt:";
            for (const track of score.tracks) {
                for (const staff of track.staves) {
                    // staff.chords is null until a staff has its first chord
                    for (const id of [...(staff.chords?.keys() ?? [])]) {
                        if (id.startsWith(prefix)) {
                            staff.chords.delete(id);
                        }
                    }
                    for (const bar of staff.bars) {
                        for (const voice of bar.voices) {
                            for (const beat of voice.beats) {
                                if (beat.chordId?.startsWith(prefix)) {
                                    beat.chordId = null;
                                    beat.style?.colors.delete(alphaTab.model.BeatSubElement.Effects);
                                }
                            }
                        }
                    }
                }
            }
            if (!this.chordsOnTab || !this.viewAnalysis) {
                return;
            }

            for (const track of score.tracks) {
                for (const staff of track.staves) {
                    if (staff.isPercussion) {
                        continue;
                    }
                    for (const bar of staff.bars) {
                        const info = this.viewAnalysis.bars[bar.index];
                        const beats = bar.voices[0]?.beats;
                        if (!info || !beats?.length) {
                            continue;
                        }
                        // Only chords that start in this bar; one carried over from the bar before has its label already
                        for (const seg of barSegments(this.viewAnalysis, info, true)) {
                            if (seg.continued || !seg.region.chord) {
                                continue;
                            }
                            const offset = (seg.at - 1) * info.ticksPerBeat;
                            const beat = beats.find((b) => b.playbackStart >= offset - 10);
                            if (!beat || beat.chordId) {
                                continue; // no beat there, or the file already names a chord on it
                            }
                            const chord = new alphaTab.model.Chord();
                            chord.name = this.chordNumeralsOnTab && seg.region.roman ? `${seg.region.name} (${seg.region.roman})` : seg.region.name;
                            chord.showDiagram = false;
                            const id = `${prefix}${bar.index}:${seg.at}`;
                            staff.addChord(id, chord);
                            beat.chordId = id;
                            beat.style ??= new alphaTab.model.BeatStyle();
                            beat.style.colors.set(alphaTab.model.BeatSubElement.Effects, alphaTab.model.Color.fromJson(DEDUCED_CHORD_COLOR));
                        }
                    }
                }
            }
        },

        setChordNumeralsOnTab(value) {
            this.chordNumeralsOnTab = value;
            this.setConfig("chordNumeralsOnTab", value);
            this.refreshColors();
        },

        setFretCaged(value) {
            this.fretCaged = value;
            try {
                localStorage.setItem("fretCaged", value ? "on" : "off");
            } catch { /* the choice just isn't remembered */ }
        },

        setFretLabels(value) {
            this.fretLabels = value;
            try {
                localStorage.setItem("fretLabels", value);
            } catch { /* the choice just isn't remembered */ }
        },

        toggleDegreeKey() {
            this.degreeKey = !this.degreeKey;
            this.setConfig("degreeKey", this.degreeKey);
        },

        toggleChordsOnTab() {
            this.chordsOnTab = !this.chordsOnTab;
            this.setConfig("chordsOnTab", this.chordsOnTab);
            this.refreshColors();
        },

        setColorModes({ tab, notes }) {
            this.colorTab = tab;
            this.colorNotes = notes;
            try {
                localStorage.setItem("noteColorModes", JSON.stringify({ tab, notes }));
            } catch (e) {
                // not remembered, still applied
            }
            this.refreshColors();
        },

        /**
         * Override hidden staves based on Style settings to fix Guitar Pro hidden tabs.
         * ⚠️ This will break drum score
         * - Style "tab": showTablature = true, showStandardNotation = false
         * - Style "score": showTablature = false, showStandardNotation = true
         * - Style "score-tab": both = true
         */
        overrideHiddenStaves(score) {
            for (const track of score.tracks) {
                for (const staff of track.staves) {
                    // Override visibility flags based on user's Style setting
                    if (this.setting.scoreStyle === "tab" || this.setting.scoreStyle === "horizontal-tab") {
                        staff.showTablature = true;
                        staff.showStandardNotation = false;
                    } else if (this.setting.scoreStyle === "score") {
                        staff.showTablature = false;
                        staff.showStandardNotation = true;
                    } else if (this.setting.scoreStyle === "score-tab") {
                        staff.showTablature = true;
                        staff.showStandardNotation = true;
                    }
                }
            }
        },

        async initSocketIO() {
            if (this.socket) {
                this.socket.disconnect();
                this.socket = null;
            }
            this.socket = connectSocketIO();

            this.socket.on("connect", () => {
                console.log("Connected to server");
            });

            this.socket.on("disconnect", () => {
                console.log("Disconnected from server");
            });

            // Play
            this.socket.on("play", () => {
                this.play();
            });

            // Pause
            this.socket.on("pause", () => {
                this.pause();
            });

            // Seek
            this.socket.on("seek", (time) => {
                if (!this.api) {
                    return;
                }
                const diff = Math.abs(this.api.timePosition - time);
                console.log(this.api.timePosition, time, diff);
                if (diff < 100) {
                    return;
                }
                this.api.timePosition = time;
            });

            this.socket.on("no-audio", () => {
                this.currentAudio = "none";
            });
        },

        async audioYoutube(videoID) {
            this.currentAudio = "youtube-" + videoID;
            this.closeAllList();
        },

        async audioFile(filename) {
            this.currentAudio = "audio-" + filename;
            this.closeAllList();
        },

        async loadLayout() {
            let saved = null;
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/layout?mode=${this.layoutMode}`, { credentials: "include" });
                const data = await res.json();
                saved = data.ok ? data.layout : null;
            } catch (e) {
                console.error("[layout] load failed, using default:", e);
            }
            this.hasSavedLayout = !!saved;
            this.hiddenItems = (saved?.hidden ?? []).map((w) => ({ i: w.id, x: w.x, y: w.y, w: w.w, h: w.h }));
            this.layout = saved
                ? sanitizeLayout(saved.widgets.map((w) => ({ i: w.id, x: w.x, y: w.y, w: w.w, h: w.h })), this.layoutMode)
                : this.defaultLayoutForLines();
        },

        // Switch between the learn and perform layouts. Anything not yet saved is saved to the layout it was made in first.
        async setLayoutMode(mode) {
            if (mode === this.layoutMode) {
                return;
            }
            if (this.layoutSaveTimer) {
                window.clearTimeout(this.layoutSaveTimer);
                this.layoutSaveTimer = null;
                await this.postLayout();
            }
            this.layoutMode = mode;
            try {
                localStorage.setItem("layoutMode", mode);
            } catch { /* private window: the choice just isn't remembered */ }
            await this.loadLayout();
        },

        async postLayout() {
            const widgets = this.layout.map(({ i, x, y, w, h }) => ({ id: i, x, y, w, h }));
            const hidden = this.hiddenItems.map(({ i, x, y, w, h }) => ({ id: i, x, y, w, h }));
            try {
                await fetch(baseURL + `/api/tab/${this.tabID}/layout?mode=${this.layoutMode}`, {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ widgets, hidden }),
                });
                this.hasSavedLayout = true;
            } catch (e) {
                console.error("[layout] save failed:", e);
            }
        },

        // Called after the user moves, resizes, adds or removes a widget
        saveLayout() {
            window.clearTimeout(this.layoutSaveTimer);
            this.layoutSaveTimer = window.setTimeout(() => {
                this.layoutSaveTimer = null;
                this.postLayout();
            }, 500);
        },

        addWidget(id) {
            const before = this.hiddenItems.find((item) => item.i === id);
            this.hiddenItems = this.hiddenItems.filter((item) => item.i !== id);
            // Back where it was, with the widgets that filled its gap pushed down again; a new one goes in the first free spot
            this.layout = before ? placeAndPush({ ...before }, this.layout) : [...this.layout, newLayoutItem(getWidgetDef(id), this.layout)];
            this.saveLayout();
        },

        // The switch bar: on shows the widget, off removes it from the page
        toggleWidget(id) {
            if (this.layout.some((item) => item.i === id)) {
                this.removeWidget(id);
            } else {
                this.addWidget(id);
            }
        },

        removeWidget(id) {
            const item = this.layout.find((it) => it.i === id);
            if (item) {
                this.hiddenItems = [...this.hiddenItems.filter((it) => it.i !== id), { i: id, x: item.x, y: item.y, w: item.w, h: item.h }];
            }
            this.layout = this.layout.filter((item) => item.i !== id);
            this.saveLayout();
        },

        async resetLayout() {
            window.clearTimeout(this.layoutSaveTimer);
            this.layoutSaveTimer = null;
            await fetch(baseURL + `/api/tab/${this.tabID}/layout?mode=${this.layoutMode}`, { method: "DELETE", credentials: "include" });
            this.hasSavedLayout = false;
            this.hiddenItems = [];
            this.layout = this.defaultLayoutForLines();
        },

        // Jump the recording (and so the tab cursor) to a time in seconds
        seekAudio(seconds) {
            if (this.currentAudio.startsWith("audio-") && this.$refs.audioPlayer) {
                this.$refs.audioPlayer.currentTime = seconds;
            }
        },

        async initAudio(filename) {
            if (!this.api) {
                return;
            }

            this.isInitializingAudio = true;
            this.closeAllList();

            const audioPlayer = this.$refs.audioPlayer;

            // Init the audio handler if not exists
            if (!this.audioHandler) {
                this.audioHandler = {
                    get backingTrackDuration() {
                        const duration = audioPlayer.duration;
                        return Number.isFinite(duration) ? duration * 1000 : 0;
                    },
                    get playbackRate() {
                        return audioPlayer.playbackRate;
                    },
                    set playbackRate(value) {
                        audioPlayer.playbackRate = value;
                    },
                    get masterVolume() {
                        return audioPlayer.volume;
                    },
                    set masterVolume(value) {
                        audioPlayer.volume = value;
                    },
                    seekTo(time) {
                        audioPlayer.currentTime = time / 1000;
                    },
                    play() {
                        audioPlayer.play();
                    },
                    pause() {
                        audioPlayer.pause();
                    },
                };

                let updateTimer = 0;
                const onTimeUpdate = () => {
                    this.mediaTime = audioPlayer.currentTime;
                    // Synth output lacks updatePosition during source switches
                    this.api?.player?.output?.updatePosition?.(
                        audioPlayer.currentTime * 1000,
                    );
                };

                audioPlayer.addEventListener("timeupdate", onTimeUpdate);
                audioPlayer.addEventListener("seeked", onTimeUpdate);
                audioPlayer.addEventListener("play", () => {
                    window.clearInterval(updateTimer);
                    this.playing = true;
                    this.api?.play();
                    updateTimer = window.setInterval(onTimeUpdate, 50);
                });

                // state updates
                audioPlayer.addEventListener("pause", () => {
                    // If the audio ended, the "pause" event will also be triggered
                    // Ignore this, because we have "ended" event to handle it
                    if (audioPlayer.ended) {
                        return;
                    }

                    // Ignore the pause caused by restarting with a count-in,
                    // otherwise it would cancel the pending count-in playback.
                    if (this.isCountingIn) {
                        return;
                    }

                    console.log("[audioPlayer] paused");
                    this.playing = false;
                    this.api.pause();
                    window.clearInterval(updateTimer);
                });
                audioPlayer.addEventListener("ended", () => {
                    console.log("[audioPlayer] ended");

                    // If isLooping is true, seek to the beginning and play again
                    // Else just pause
                    if (this.isLooping) {
                        audioPlayer.currentTime = 0;
                        audioPlayer.play();
                    } else {
                        this.playing = false;
                        this.api.pause();
                        window.clearInterval(updateTimer);
                    }
                });
                audioPlayer.addEventListener("volumechange", () => {
                    this.api.masterVolume = audioPlayer.volume;
                });
                audioPlayer.addEventListener("ratechange", () => {
                    this.api.playbackSpeed = audioPlayer.playbackRate;
                });
            }

            // Bug? If change to EnabledExternalMedia, and this.api.updateSettings(), this sync point can not be applied correctly.
            // So it must change to EnabledSynthesizer first, then change to EnabledExternalMedia
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();

            let found = false;
            let syncMethod = null;
            let syncData = null;

            // Get offset from audioList
            for (const audio of this.audioList) {
                if (audio.filename === filename) {
                    this.audio = audio;
                    this.audioBaseline = this.syncSignature(audio);
                    syncMethod = audio.syncMethod;
                    syncData = audio.syncMethod === "advanced" ? audio.advancedSync : audio.simpleSync;

                    if (audio.syncMethod === "advanced") {
                        this.advancedSync(audio.advancedSync);
                    } else {
                        this.simpleSync(audio.simpleSync);
                    }
                    found = true;
                    break;
                }
            }

            // Probably provided an audio file not in the list, switch to synth
            if (!found) {
                this.isInitializingAudio = false;
                notify({
                    type: "error",
                    title: "Error",
                    text: "Audio file not found, fallback to synth.",
                });
                this.currentAudio = "synth";
                return;
            }

            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledExternalMedia;
            this.api.updateSettings();

            this.api.player.output.handler = this.audioHandler;

            const path = baseURL + `/api/tab/${this.tabID}/audio/${encodeURIComponent(filename)}`;

            audioPlayer.src = path;
            audioPlayer.load();
            audioPlayer.playbackRate = this.api.playbackSpeed;

            // Switching in an external audio element resets it to position 0,
            // which drags the cursor to the first bar. If a playback range is
            // highlighted, seek the cursor back to its start once the audio is
            // actually loaded (earlier seeks are ignored by the element).
            audioPlayer.addEventListener("loadeddata", () => this.seekToHighlightedRangeStart(), { once: true });
            audioPlayer.addEventListener("canplay", () => this.seekToHighlightedRangeStart(), { once: true });
            if (audioPlayer.readyState >= 1) {
                this.seekToHighlightedRangeStart();
            }

            this.pause();

            // Re-apply sync points after pause() completes (pause triggers playing watcher which calls updateSettings)
            await this.$nextTick();
            if (syncMethod === "advanced") {
                this.advancedSync(syncData);
            } else {
                this.simpleSync(syncData);
            }

            this.isInitializingAudio = false;
        },

        async initYoutube(videoID) {
            this.isInitializingAudio = true;
            this.closeAllList();

            if (!this.youtubePlayer) {
                await this.initYoutubePlayer();
            }

            // Bug? If change to EnabledExternalMedia, and this.api.updateSettings(), this sync point can not be applied correctly.
            // So it must change to EnabledSynthesizer first, then change to EnabledExternalMedia
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();

            let found = false;
            let syncMethod = null;
            let syncData = null;

            // Get offset from youtubeList
            for (const yt of this.youtubeList) {
                if (yt.videoID === videoID) {
                    this.youtube = yt;
                    syncMethod = yt.syncMethod;
                    syncData = yt.syncMethod === "advanced" ? yt.advancedSync : yt.simpleSync;

                    if (yt.syncMethod === "advanced") {
                        this.advancedSync(yt.advancedSync);
                    } else {
                        this.simpleSync(yt.simpleSync);
                    }
                    found = true;
                    break;
                }
            }

            // Probably provided a video ID not in the list, switch to synth
            if (!found) {
                this.isInitializingAudio = false;
                notify({
                    type: "error",
                    title: "Error",
                    text: "YouTube video not found, fallback to synth.",
                });
                this.currentAudio = "synth";
                return;
            }

            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledExternalMedia;
            this.api.updateSettings();

            this.api.player.output.handler = this.alphaTabYoutubeHandler;
            this.youtubePlayer.cueVideoById(videoID);
            this.youtubePlayer.setPlaybackRate(this.api.playbackSpeed);
            this.pause();

            // Re-apply sync points after pause() completes (pause triggers playing watcher which calls updateSettings)
            await this.$nextTick();
            if (syncMethod === "advanced") {
                this.advancedSync(syncData);
            } else {
                this.simpleSync(syncData);
            }

            this.isInitializingAudio = false;
        },

        async initYoutubePlayer() {
            const ytWarning = setTimeout(() => {
                notify({
                    type: "warning",
                    title: "Warning",
                    text: "If YouTube is taking too long to load, please refresh the page.",
                });
            }, 5000);

            this.$refs.youtube.innerHTML = "";

            const isScriptLoaded = typeof YT !== "undefined";
            console.log("isScriptLoaded:", isScriptLoaded);

            // Create playerElement inside this.$refs.youtube
            const playerElement = document.createElement("div");
            this.$refs.youtube.appendChild(playerElement);

            if (!isScriptLoaded) {
                const tag = document.createElement("script");
                tag.src = "https://www.youtube.com/player_api";
                const firstScriptTag = document.getElementsByTagName("script")[0];
                firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
                console.log("Loading YouTube API");

                const youtubeApiReady = Promise.withResolvers();
                window.onYouTubePlayerAPIReady = youtubeApiReady.resolve;
                await youtubeApiReady.promise;
                console.log("YouTube API ready");

                // Now Youtube Script is loaded
                // The YT object is now available globally, even if vue route changed. Be careful.
            } else {
                console.log("YouTube API already loaded");
            }

            const youtubePlayerReady = Promise.withResolvers();
            let currentTimeInterval = 0;
            const player = new YT.Player(playerElement, {
                height: "180",
                width: "320",
                //videoId: videoID,
                playerVars: { "autoplay": 0 }, // we do not want autoplay
                events: {
                    "onReady": (e) => {
                        youtubePlayerReady.resolve();
                    },

                    // when the player state changes we update alphatab accordingly.
                    "onStateChange": (e) => {
                        //
                        switch (e.data) {
                            case YT.PlayerState.PLAYING:
                                currentTimeInterval = window.setInterval(() => {
                                    this.api?.player?.output?.updatePosition?.(player.getCurrentTime() * 1000);
                                }, 50);
                                this.playing = true;
                                this.api?.play();
                                break;
                            case YT.PlayerState.ENDED:
                                window.clearInterval(currentTimeInterval);
                                this.playing = false;
                                this.api?.stop();
                                break;
                            case YT.PlayerState.PAUSED:
                                window.clearInterval(currentTimeInterval);
                                // Ignore the pause caused by restarting with a count-in,
                                // otherwise it would cancel the pending count-in playback.
                                if (this.isCountingIn) {
                                    break;
                                }
                                this.playing = false;
                                this.api?.pause();
                                break;
                            default:
                                break;
                        }
                    },
                    "onPlaybackRateChange": (e) => {
                        this.api.playbackSpeed = e.data;
                    },
                    "onError": (e) => {
                        youtubePlayerReady.reject(e);
                    },
                },
            });

            await youtubePlayerReady.promise;
            console.log("YouTube Player ready");

            let initialSeek = -1;
            const alphaTabYoutubeHandler = {
                get backingTrackDuration() {
                    return player.getDuration() * 1000;
                },
                get playbackRate() {
                    console.log("Get playback rate:", player.getPlaybackRate());
                    return player.getPlaybackRate();
                },
                set playbackRate(value) {
                    console.log("Set playback rate:", value);
                    player.setPlaybackRate(value);
                },
                get masterVolume() {
                    return player.getVolume() / 100;
                },
                set masterVolume(value) {
                    player.setVolume(value * 100);
                },
                seekTo(time) {
                    if (
                        player.getPlayerState() !== YT.PlayerState.PAUSED &&
                        player.getPlayerState() !== YT.PlayerState.PLAYING
                    ) {
                        initialSeek = time / 1000;
                    } else {
                        player.seekTo(time / 1000);
                    }
                },
                play() {
                    player.playVideo();
                    if (initialSeek >= 0) {
                        player.seekTo(initialSeek);
                        initialSeek = -1;
                    }
                },
                pause() {
                    player.pauseVideo();
                },
            };

            this.youtubePlayer = player;
            this.alphaTabYoutubeHandler = alphaTabYoutubeHandler;
            clearTimeout(ytWarning);
        },

        getStaveProfile() {
            let profile;
            if (this.setting.scoreStyle === "tab" || this.setting.scoreStyle === "horizontal-tab") {
                profile = StaveProfile.Tab;
            } else if (this.setting.scoreStyle === "score") {
                profile = StaveProfile.Score;
            } else if (this.setting.scoreStyle === "score-tab") {
                profile = StaveProfile.ScoreTab;
            } else {
                profile = StaveProfile.Default;
            }

            // The note-name staff mirrors a tab staff, so it needs one (not score-only, not drums)
            if (this.noteNames && profile !== StaveProfile.Score && !this.isDrum()) {
                const key = this.viewAnalysis?.key.overall;
                return noteNamesProfile(profile, this.viewShift, key ? keyUsesFlats(key.tonic, key.mode) : false);
            }
            return profile;
        },

        // Key and chords for the whole song, from every pitched part (not just the one on screen)
        runAnalysis(score = this.api?.score) {
            if (!score) {
                return;
            }
            try {
                // markRaw: it is large, read-only and replaced wholesale, so Vue need not proxy it
                this.analysis = markRaw(analyzeScore(score, { crossCheckKey: this.crossCheckKey }));
                // The note-name staff is spelled from the key, which is only known now
                this.$nextTick(() => this.updateNoteNameProfile());
            } catch (e) {
                console.error("[analysis] failed:", e);
                this.analysis = null;
            }
        },

        // Ticks into a bar for a player tick, or null if that tick is not inside the bar. Uses alphaTab's tick
        // lookup (the same internal the selection code already uses).
        tickInBar(bar, playerTick) {
            const masterBar = this.api?.score?.masterBars[bar];
            const start = masterBar ? this.api._tickCache?.getMasterBarStart?.(masterBar) : undefined;
            if (start === undefined || playerTick === undefined) {
                return null;
            }
            const tick = playerTick - start;
            return tick >= 0 && tick < masterBar.calculateDuration() ? tick : null;
        },

        setShapeStrings(value) {
            this.shapeStrings = value;
            try {
                localStorage.setItem("shapeStrings", String(value));
            } catch (e) {
                // not remembered, still applied
            }
        },

        setShapeOrder(value) {
            this.shapeOrder = value;
            try {
                localStorage.setItem("shapeOrder", value);
            } catch (e) {
                // not remembered, still applied
            }
        },

        setTuningView(value) {
            this.tuningView = value;
            this.setConfig("tuningView", value);
            this.refreshColors();
            this.updateNoteNameProfile();
        },

        // Open strings of a staff as the pitches they sound, lowest first. This is the tuning the file declares (a tab of a
        // guitar tuned down already says so, and its fret numbers are for that guitar) less any transposition the file
        // sets, which is what alphaTab does to every note too. So the notes the analysis hears and these strings agree,
        // and the shift is only ever the gap to standard tuning, never counted twice.
        soundingStrings(staff) {
            if (!staff?.tuning?.length) {
                return null;
            }
            return [...staff.tuning].reverse().map((pitch) => pitch - (staff.transpositionPitch || 0));
        },

        // The note-name staff is part of the stave profile, so a changed shift or spelling needs a re-render
        updateNoteNameProfile() {
            if (!this.api || !this.noteNames) {
                return;
            }
            const profile = this.getStaveProfile();
            if (profile !== this.api.settings.display.staveProfile) {
                this.api.settings.display.staveProfile = profile;
                this.api.updateSettings();
                this.api.render();
            }
        },

        setCrossCheckKey(value) {
            this.crossCheckKey = value;
            this.setConfig("crossCheckKey", value);
            this.runAnalysis();
            this.refreshColors();
        },

        /**
         * Move the song position to a linear tick (the start of a bar or a chord). This is the one place every widget
         * goes through to move the position: the player seeks, the tab scrolls to the bar, and the widgets that follow
         * along are told at once instead of waiting for the player to report back (it only does so while playing).
         */
        seekToTick(tick) {
            const masterBars = this.api?.score?.masterBars;
            if (!masterBars?.length) {
                return;
            }
            let bar = masterBars.findIndex((mb) => tick >= mb.start && tick < mb.start + mb.calculateDuration());
            if (bar < 0) {
                bar = tick < 0 ? 0 : masterBars.length - 1;
            }
            const masterBar = masterBars[bar];
            const offset = Math.max(0, Math.min(masterBar.calculateDuration() - 1, tick - masterBar.start));
            // The player counts ticks its own way (alphaTab's lookup); for the first time through a bar it is the same
            const playerStart = this.api._tickCache?.getMasterBarStart?.(masterBar) ?? masterBar.start;

            this.lastPlayerTick = playerStart + offset;
            this.playPos = { bar, tick: offset };
            this.api.tickPosition = playerStart + offset;
            this.scrollTabToBar(bar);
        },

        // Bring a bar into view in the Tab widget
        scrollTabToBar(bar) {
            const bounds = this.api?.renderer?.boundsLookup?.findMasterBarByIndex?.(bar);
            const box = this.$refs.tabScroll;
            if (bounds && box) {
                box.scrollTo({ top: Math.max(0, bounds.realBounds.y - 70), behavior: "smooth" });
            }
        },

        toggleNoteNames() {
            this.noteNames = !this.noteNames;
            this.setConfig("noteNames", this.noteNames);
            if (!this.api) {
                return;
            }
            this.api.settings.display.staveProfile = this.getStaveProfile();
            this.api.updateSettings();
            this.api.render();
        },

        async audioSynth() {
            this.currentAudio = "synth";
            this.closeAllList();
        },

        async initSynth() {
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();
            this.pause();
        },

        async audioBackingTrack() {
            if (!this.hasBackingTrack()) {
                notify({
                    type: "error",
                    title: "Error",
                    text: "No backing track found in this tab.",
                });
                return;
            }
            this.currentAudio = "backingTrack";
            this.closeAllList();
        },

        /**
         * Check if the current track is a drum track (program 0).
         * this.selectedTrack must be set before calling this function.
         * @returns {boolean}
         */
        isDrum() {
            if (!this.api || !this.api.score || !this.api.score.tracks) {
                return false;
            }
            const track = this.api.score.tracks[this.selectedTrack];
            return track.playbackInfo.program === 0;
        },

        /**
         * Change the displayed track.
         * @param trackID
         * @returns {Promise<void>}
         */
        async changeTrack(trackID, { follow = false } = {}) {
            const fromDrum = this.isDrum();
            this.selectedTrack = trackID;
            const isDrum = this.isDrum();

            // Picking a track by hand ends any part plan: it would only switch straight back
            if (!follow && this.parts.mode !== "off") {
                this.setParts({ ...this.parts, mode: "off", customId: null });
            }

            // If switching from/to drum track, need to re-render the whole score
            // Due to the bug that Drum is not able to render in Tab View
            if (fromDrum || isDrum) {
                await this.load(trackID);
            } else {
                this.api.renderTracks([this.api.score.tracks[trackID]]);
                // A change made by following a plan is not the track the user picked, so it is not remembered
                if (!follow) {
                    this.setConfig("trackID", trackID);
                }
            }

            // Following a plan keeps the practice range: the bars are the same in every track
            if (!follow) {
                // A practice range is tied to the previous instrument's bars, so it
                // must not carry over to the newly selected track.
                this.api.playbackRange = null;
                this.api.clearPlaybackRangeHighlight();

                this.closeAllList();
            }
        },

        // The starting layout, with Next Lyric as tall as its chosen number of lines needs (the default is made for two)
        defaultLayoutForLines() {
            const extra = (this.nextLyricLines - 2) * 2;
            return defaultLayout(this.layoutMode).map((item) => (item.i === "nextLyric" ? { ...item, h: Math.max(3, item.h + extra) } : item));
        },

        // Next Lyric shows 1 to 4 lines. The widget grows or shrinks with it, two grid rows a line, and the widgets
        // around it are pushed down or pulled up by the grid.
        setNextLyricLines(lines) {
            const next = Math.min(4, Math.max(1, Math.round(lines)));
            const change = next - this.nextLyricLines;
            this.nextLyricLines = next;
            try {
                localStorage.setItem("nextLyricLines", String(next));
            } catch (e) {
                // not remembered, still applied
            }
            const def = getWidgetDef("nextLyric");
            const resize = (item) => ({ ...item, h: Math.max(def.minH, item.h + change * 2) });
            this.layout = this.layout.map((item) => (item.i === "nextLyric" ? resize(item) : item));
            // A hidden one comes back at the new size too
            this.hiddenItems = this.hiddenItems.map((item) => (item.i === "nextLyric" ? resize(item) : item));
            if (change !== 0) {
                this.saveLayout();
            }
        },

        // Save the parts settings for this song (this browser, like the other per-song view settings)
        setParts(parts) {
            const barCount = this.api?.score?.masterBars.length ?? 0;
            const valid = this.partInfo.map((t) => t.index);
            this.parts = {
                mode: parts.mode,
                customId: parts.customId ?? null,
                custom: parts.custom.map((c) => ({ id: c.id, name: c.name, plan: normalisePlan(c.plan, barCount, valid) })),
            };
            this.setConfig("parts", this.parts);
        },

        // Draw the plan on one whole-song track, each bar from the part the plan names, tinted by part. When that cannot be
        // made, fall back to switching tracks as the playing bar crosses into another part.
        async followParts() {
            const score = this.api?.score;
            if (!score || this.partSwitching) {
                return;
            }
            const plan = this.activePlan;
            if (!plan) {
                // Parts switched off: leave the whole-song track for a real one
                if (this.partsTrack >= 0 && this.selectedTrack === this.partsTrack) {
                    this.partSwitching = true;
                    try {
                        await this.changeTrack(trackForBar(plan ?? { segments: [] }, 0, this.getConfig("trackID", 0)), { follow: true });
                    } finally {
                        this.partSwitching = false;
                    }
                }
                return;
            }
            if (await this.showPartsTrack(plan)) {
                return;
            }
            const want = trackForBar(plan, this.playPos.bar, this.selectedTrack);
            if (want === this.selectedTrack || !score.tracks[want]) {
                return;
            }
            this.partSwitching = true;
            this.changeTrack(want, { follow: true }).finally(() => {
                this.partSwitching = false;
            });
        },

        // Make (or remake) the whole-song track for the plan and show it. False when it could not be made.
        async showPartsTrack(plan) {
            const key = JSON.stringify(plan);
            if (this.partsTrack >= 0 && this.partsKey === key && this.selectedTrack === this.partsTrack) {
                return true;
            }
            const score = this.api.score;
            this.partSwitching = true;
            try {
                // A drum kit cannot be drawn alongside: get onto the first part's track before adding to the score
                if (this.isDrum()) {
                    await this.changeTrack(trackForBar(plan, 0), { follow: true });
                }
                const names = new Map(this.partInfo.map((t) => [t.index, t.name]));
                const made = attachPartsTrack(alphaTab, score, plan, names, this.partsTrack);
                if (!made) {
                    return false;
                }
                this.partsTrack = made.index;
                this.partsKey = key;
                this.selectedTrack = made.index;
                try {
                    this.api.changeTrackMute([score.tracks[made.index]], true);
                } catch (e) {
                    // the track is on its own silent channel anyway
                }
                this.applyColors(score);
                this.applyChordOverlay(score);
                this.api.renderTracks([score.tracks[made.index]]);
                return true;
            } catch (e) {
                console.error("Whole-song parts track failed", e);
                return false;
            } finally {
                this.partSwitching = false;
            }
        },

        showList(type) {
            if (type === "track") {
                this.showTrackList = !this.showTrackList;
                this.showAudioList = false;
                this.showPracticePanel = false;
            } else if (type === "audio") {
                this.showAudioList = !this.showAudioList;
                this.showTrackList = false;
                this.showPracticePanel = false;
            }
        },

        togglePracticePanel() {
            this.showPracticePanel = !this.showPracticePanel;
            this.showTrackList = false;
            this.showAudioList = false;
        },

        setSpeed(percent) {
            this.speed = percent;
        },

        nudgeSpeed(delta) {
            this.speed = Math.max(20, Math.min(1000, (Number(this.speed) || 100) + delta));
        },

        resetProgress() {
            this.loopCount = 0;
            this.speed = this.progressBaseSpeed;
        },

        closeAllList() {
            this.showTrackList = false;
            this.showAudioList = false;
            this.showPracticePanel = false;
        },

        toggleSolo(trackID) {
            if (!this.api) {
                return;
            }

            if (this.soloTrackID === trackID) {
                this.api.changeTrackMute(this.api.score.tracks, false);
                this.soloTrackID = -1;
                this.muteTrackList = {};
            } else {
                const muteList = [];
                const soloList = [];

                for (const track of this.api.score.tracks) {
                    if (track.index !== trackID) {
                        muteList.push(track);
                        this.muteTrackList[track.index] = true;
                    } else {
                        soloList.push(track);
                        this.muteTrackList[track.index] = false;
                    }
                }

                this.api.changeTrackMute(muteList, true);
                this.api.changeTrackMute(soloList, false);

                this.soloTrackID = trackID;
            }
        },

        toggleMute(trackID) {
            this.soloTrackID = -1;

            this.muteTrackList[trackID] = !this.muteTrackList[trackID];

            const mute = this.muteTrackList[trackID];

            this.api.changeTrackMute([
                this.api.score.tracks[trackID],
            ], mute);
        },

        toggleVolume(trackID, volume) {
            if (!this.api) {
                return;
            }
            const track = this.api.score.tracks.find(({ index }) => index === trackID);
            this.api.changeTrackVolume(track, volume / 100);
        },

        edit() {
            this.$router.push(`/tab/${this.tabID}/edit/info`);
        },

        hasBackingTrack() {
            return !!this.api.score.backingTrack;
        },

        setConfig(key, value) {
            localStorage.setItem(`tab-${this.tabID}-${key}`, JSON.stringify(value));
        },

        getConfig(key, defaultValue) {
            const value = localStorage.getItem(`tab-${this.tabID}-${key}`);
            if (value === null) {
                return defaultValue;
            }
            return JSON.parse(value);
        },

        async saveYoutube() {
            let res;
            try {
                res = await fetch(baseURL + `/api/tab/${this.tabID}/youtube/${this.youtube.videoID}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: this.youtube.syncMethod,
                        simpleSync: this.youtube.simpleSync,
                        advancedSync: this.youtube.advancedSync,
                    }),
                });

                await checkFetch(res);
            } catch (e) {
                generalError(e);
            }
        },

        syncSignature(audio) {
            return audio ? JSON.stringify([audio.syncMethod, audio.simpleSync, (audio.advancedSync || "").trim()]) : "";
        },

        // The sync saved on the server for this recording now, or null if it cannot be read
        async savedSyncSignature(filename) {
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}`, { credentials: "include" });
                const data = await res.json();
                const saved = (data.audioList ?? []).find((a) => a.filename === filename);
                return saved ? this.syncSignature(saved) : null;
            } catch (e) {
                return null;
            }
        },

        // Back in this window after being away: has another window saved a different sync?
        async checkSyncCurrent() {
            if (document.visibilityState !== "visible" || !this.audio?.filename || !this.audioBaseline) {
                return;
            }
            const saved = await this.savedSyncSignature(this.audio.filename);
            if (saved !== null && saved !== this.audioBaseline) {
                notify({ text: "A different sync was saved for this recording. Reload this page to use it.", type: "warning" });
            }
        },

        async saveAudio() {
            // This page holds the sync it loaded. If another window has saved a different one since, writing this
            // page's copy would undo it, so it is left alone.
            const saved = await this.savedSyncSignature(this.audio.filename);
            if (saved !== null && saved !== this.audioBaseline) {
                notify({ text: "A newer sync was saved elsewhere, so this change was not saved. Reload the page to use the newer one.", type: "warning" });
                return;
            }
            let res;
            try {
                res = await fetch(baseURL + `/api/tab/${this.tabID}/audio/${this.audio.filename}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: this.audio.syncMethod,
                        simpleSync: this.audio.simpleSync,
                        advancedSync: this.audio.advancedSync,
                    }),
                });

                await checkFetch(res);
                this.audioBaseline = this.syncSignature(this.audio);
            } catch (e) {
                generalError(e);
            }
        },

        /**
         * Move the cursor to the previous/next bar.
         * @param steps Number of bars to move. Negative for previous bars.
         */
        moveToBar(steps) {
            try {
                if (!this.api || !this.api.score || !this.api.score.masterBars || this.api.score.masterBars.length === 0) {
                    return;
                }

                const masterBars = this.api.score.masterBars;
                const currentTick = Number(this.api.tickPosition ?? 0);
                let index = 0;
                for (let i = 0; i < masterBars.length; i++) {
                    const masterBarStart = masterBars[i].start ?? 0;
                    if (masterBarStart <= currentTick) {
                        index = i;
                    } else {
                        break;
                    }
                }

                let target = index + steps;
                if (target < 0) target = 0;
                if (target >= masterBars.length) target = masterBars.length - 1;

                const targetTick = masterBars[target].start ?? 0;
                this.api.tickPosition = targetTick;
            } catch (err) {
                console.error("moveToBar error:", err);
            }
        },
    },
});
</script>

<template>
    <div class="main" :class='{ "light": this.setting.scoreColor === "light" }'>
        <h1>{{ tab.title }}</h1>
        <h2>{{ tab.artist }}</h2>
        <div v-if="drill" class="drill-bar">
            <span class="cat">{{ drill.category }}</span>
            <span class="round">
                <b>{{ speed }}</b> BPM
                <span class="loops" v-if="isLooping">Loop {{ Math.min(drillLoops + 1, drill.loops) }} of {{ drill.loops }}</span>
                <span class="loops" v-else>One pass. Turn Loop on to repeat it {{ drill.loops }} times.</span>
            </span>
            <span class="how">{{ drill.how }}</span>
        </div>
        <div class="key-signature badge bg-secondary" v-if="keySignature && setting.showKeySignature">
            {{ keySignature }}
        </div>
        <WidgetBar
            :active="layout.map((item) => item.i)"
            :mode="layoutMode"
            :can-reset="hasSavedLayout"
            :chords-on-tab="chordsOnTab"
            :note-names="noteNames"
            :tuning-views="tuningFacts?.views ?? []"
            :tuning-view="activeTuningView"
            :tuning-hint="tuningFacts?.hint ?? ''"
            :tuning-name="tab.tuning || ''"
            :parts-on="parts.mode !== 'off'"
            @open-parts="showParts = true"
            @update:tuning-view="setTuningView"
            @open-tuning-help="showTuningHelp = true"
            @toggle-chords-on-tab="toggleChordsOnTab()"
            @toggle-note-names="toggleNoteNames()"
            @update:mode="setLayoutMode"
            @toggle="toggleWidget"
            @reset="resetLayout()"
        />

        <TuningDialog v-model="showTuningHelp" :facts="tuningDialogFacts" />
        <PartsDialog
            v-model="showParts"
            :tracks="partInfo"
            :bar-count="api?.score?.masterBars.length ?? 0"
            :suggestion="partSuggestion"
            :parts="parts"
            :current-bar="playPos.bar"
            @update:parts="setParts"
        />

        <WidgetGrid
            v-if="layout.length > 0"
            v-model:layout="layout"
            :light='setting.scoreColor === "light"'
            @changed="saveLayout()"
            @remove="removeWidget"
        >
            <template #tab>
                <div class="tab-widget">
                    <!-- Options that change what the tab shows live here, not in the playback toolbar -->
                    <div class="tab-options">
                        <IconToggle name="chordNames" :on="chordsOnTab" title="Chord names above the tab staff: amber ones were worked out from the notes, the others are written in the tab" @click="toggleChordsOnTab()" />
                        <button class="degree-toggle" :class="{ on: degreeKey }" role="switch" :aria-checked="degreeKey" title="Show the note colours beside the tab" aria-label="Show the note colours beside the tab" @click="toggleDegreeKey()">
                            <i v-for="c in degreeSwatches" :key="c" :style="{ background: c }"></i>
                        </button>
                        <IconToggle name="noteNames" :on="noteNames" title="Note names on a staff under the tab" @click="toggleNoteNames()" />
                    </div>
                    <div class="tab-body">
                        <DegreeKey v-if="degreeKey && degreeKeyMode" :mode="degreeKeyMode" />
                        <div class="tab-scroll" ref="tabScroll">
                            <div ref="bassTabContainer" v-pre></div>
                        </div>
                    </div>
                </div>
            </template>
            <template #key>
                <KeyWidget
                    :analysis="viewAnalysis"
                    :shift="tuningShiftValue"
                    :view="keyView"
                    :position="playPos"
                    :cross-check="crossCheckKey"
                    @update:cross-check="setCrossCheckKey"
                    @seek="seekToTick"
                />
            </template>
            <template #chords>
                <ChordWidget
                    :analysis="viewAnalysis"
                    :position="playPos"
                    :numerals-on-tab="chordNumeralsOnTab"
                    @update:numerals-on-tab="setChordNumeralsOnTab"
                    @seek="seekToTick"
                />
            </template>
            <template #nextLyric>
                <NextLyricWidget :tab-id="String(tabID)" :time='currentAudio.startsWith("audio-") ? mediaTime : null' :lines="nextLyricLines" @update:lines="setNextLyricLines" />
            </template>
            <template #fretboard>
                <FretboardWidget
                    :analysis="viewAnalysis"
                    :position="playPos"
                    :tuning="viewTuning"
                    :tab-strings="trackTuning"
                    :standard-note="activeTuningView === 'standard'"
                    :tuning-name="tab.tuning || ''"
                    :playing="playingFrets"
                    :labels="fretLabels"
                    :caged="fretCaged"
                    @update:labels="setFretLabels"
                    @update:caged="setFretCaged"
                />
            </template>
            <template #shapes>
                <ChordShapeWidget
                    :analysis="viewAnalysis"
                    :position="playPos"
                    :song-tuning="viewSongTuning"
                    :song-tuning-name="tab.tuning || ''"
                    :tuning-mode="shapeTuning"
                    :string-set="shapeStrings"
                    :shell-order="shapeOrder"
                    @update:string-set="setShapeStrings"
                    @update:shell-order="setShapeOrder"
                    @seek="seekToTick"
                />
            </template>
            <template #legend>
                <LegendWidget
                    :modes="{ tab: colorTab, notes: colorNotes }"
                    :note-names="noteNames"
                    @update:modes="setColorModes"
                />
            </template>
            <template #lyrics>
                <LyricsPanel
                    :tab-id="String(tabID)"
                    :time='currentAudio.startsWith("audio-") ? mediaTime : null'
                    @seek="seekAudio"
                />
            </template>
        </WidgetGrid>

        <!-- Just add a margin, don't let youtube player overlay the tab -->
        <div :class='{ "yt-margin": currentAudio.startsWith(`youtube-`) }'></div>

        <!-- Drill Dog: how did that feel? -->
        <div v-if="drill && drillCheck" class="drill-check-backdrop">
            <div class="drill-check" role="dialog" aria-modal="true" aria-label="How did that feel">
                <template v-if="drillCheck.saved === null">
                    <h3>How did <b>{{ drillCheck.bpm }} BPM</b> feel?</h3>
                    <p class="sub">{{ isLooping ? `${drill.loops} loops of` : "One pass of" }} {{ tab.title }}</p>
                    <div class="choices">
                        <button class="choice drop" :disabled="drillSaving" @click="answerDrill('drop')">
                            <span class="what">Too fast</span>
                            <span class="to">Drop back to {{ Math.max(20, drillCheck.bpm - 3) }}</span>
                        </button>
                        <button class="choice stay" :disabled="drillSaving" @click="answerDrill('stay')">
                            <span class="what">Nearly there</span>
                            <span class="to">Stay at {{ drillCheck.bpm }}</span>
                        </button>
                        <button class="choice level-up" :disabled="drillSaving" @click="answerDrill('progress')">
                            <span class="what">Comfortable</span>
                            <span class="to">Progress to {{ drillCheck.bpm + 3 }}</span>
                        </button>
                    </div>
                    <button class="skip" @click="drillSkip()">Skip, don't rate this round</button>
                </template>
                <template v-else>
                    <h3>Saved. Next time: <b>{{ drillCheck.saved }} BPM</b></h3>
                    <div class="after">
                        <button class="btn btn-secondary" @click="drillAgain()">Go again at {{ drillCheck.saved }}</button>
                        <button class="btn btn-primary" @click="nextDrill()">Next drill 🐾</button>
                        <router-link class="btn btn-outline-secondary" to="/">All drills</router-link>
                    </div>
                </template>
            </div>
        </div>

        <div class="toolbar" :class='{ "auto-hide": setting.toolbarAutoHide }'>
            <div class="scroll">
                <div class="track-selector selector" ref="trackSelector">
                    <div class="button" @click='showList("track")'>
                        <span v-if="tracks.length > 0">{{ selectedTrack === partsTrack ? "Parts (whole song)" : tracks[selectedTrack].name }}</span>
                        <span v-else>Loading...</span>
                    </div>
                </div>

                <div class="audio-selector selector" ref="audioSelector" v-if="!drill">
                    <div class="button" @click='showList("audio")'>
                        Audio and Sync
                    </div>
                </div>
                <SyncBadge :accuracy="currentSyncAccuracy" v-if="!drill" />
                <span class="dock-sep"></span>

                <button class="btn btn-warning" @click="playFromHighlightedRange()" v-if="playbackRange">
                    <font-awesome-icon :icon='["fas", "play"]' />
                    Restart
                </button>

                <div class="btn-group transport" role="group" aria-label="Transport">
                    <button class="btn btn-secondary" title="Back to the start" @click="restartSong()">
                        <font-awesome-icon :icon='["fas", "backward-step"]' />
                    </button>
                    <button class="btn btn-secondary" title="Back a bar" @click="rewindBar()">
                        <font-awesome-icon :icon='["fas", "backward"]' />
                    </button>
                </div>

                <button class="btn btn-primary" @click="playPause" :class="{ active: playing }">
                    <span v-if="!playing">
                        <font-awesome-icon :icon='["fas", "play"]' />
                        Play
                    </span>
                    <span v-else>
                        <font-awesome-icon :icon='["fas", "pause"]' />
                        Pause
                    </span>
                </button>
                <button class="btn btn-secondary" title="Forward a bar" @click="forwardBar()">
                    <font-awesome-icon :icon='["fas", "forward"]' />
                </button>
                <span class="dock-sep"></span>
                <button class="btn btn-secondary" @click="loop()" :class="{ active: isLooping }">
                    <font-awesome-icon :icon='["fas", "check"]' v-if="isLooping" />
                    Loop
                </button>
                <button class="btn btn-secondary" @click="countIn()" :class='{ active: enableCountIn }'>
                    <font-awesome-icon :icon='["fas", "check"]' v-if="enableCountIn" />
                    Count in
                </button>
                <button class="btn btn-secondary" @click="metronome()" :class='{ active: enableMetronome, disabled: currentAudio !== "synth" }'>
                    <font-awesome-icon :icon='["fas", "check"]' v-if="enableMetronome" />
                    Metronome
                </button>

                <span class="dock-sep"></span>
                <div class="select-percentage drill-bpm" v-if="drill">
                    <button class="step" title="3 BPM slower" @click="nudgeBpm(-3)">−3</button>
                    <input type="number" class="form-control" min="20" max="300" step="3" v-model="speed" @change="drillLoops = 0" />
                    <span class="unit">BPM</span>
                    <button class="step" title="3 BPM faster" @click="nudgeBpm(3)">+3</button>
                </div>
                <div class="select-percentage" v-else>
                    Speed: <input type="number" class="form-control" min="0" max="1000" step="1" v-model="speed" /> (%)
                </div>

                <button class="btn btn-secondary" v-if="!drill" @click="togglePracticePanel()" :class="{ active: showPracticePanel }">
                    <font-awesome-icon :icon='["fas", "check"]' v-if="showPracticePanel" />
                    Practice
                </button>

                <div class="btn-edit" v-if="isLoggedIn">
                    <button class="btn btn-secondary" @click="edit()">
                        Edit
                    </button>
                </div>
            </div>

            <div class="track-list list" v-if="showTrackList" ref="trackList">
                <div class="p-2 text-end list-header">
                    <font-awesome-icon :icon='["fas", "xmark"]' class="me-2 close" @click="showTrackList = false" />
                </div>

                <div class="track item" v-for="track in tracks" :key="track.id" :class="{ active: selectedTrack === track.id }">
                    <div class="name" @click="changeTrack(track.id)">{{ track.name }}</div>
                    <div class="list-button solo" @click="toggleSolo(track.id)" :class="{ active: soloTrackID === track.id }">Solo</div>
                    <div class="list-button mute" @click="toggleMute(track.id)" :class="{ active: muteTrackList[track.id] }">Mute</div>
                    <div class="list-button select-percentage">
                        Volume: <input type="number" min="0" max="1000" step="1" value="100" @change="toggleVolume(track.id, $event.target.value)" /> (%)
                    </div>
                </div>
            </div>

            <div class="audio-list list" v-if="showAudioList" ref="audioList">
                <div class="list-header audio-head">
                    <div class="audio-title">Audio and Sync</div>
                    <font-awesome-icon :icon='["fas", "xmark"]' class="close" @click="showAudioList = false" />
                </div>

                <div class="audio-group">What plays</div>
                <div class="audio item" @click="audioSynth" :class='{ active: currentAudio === "synth" }'>
                    <span class="mark"></span>
                    <div class="name">Synth<span class="sub">Built-in guitar sound, always in time</span></div>
                </div>
                <div class="audio item" @click="audioBackingTrack" :class='{ active: currentAudio === "backingTrack" }' v-if="enableBackingTrack">
                    <span class="mark"></span>
                    <div class="name">Embedded backing track<span class="sub">From the tab file</span></div>
                </div>
                <div class="audio item" @click='currentAudio = "none"; closeAllList()' :class='{ active: currentAudio === "none" }'>
                    <span class="mark"></span>
                    <div class="name">No audio<span class="sub">Silent, the tab still follows the cursor</span></div>
                </div>

                <div class="audio-group">Recordings, locked to the tab</div>
                <div class="audio item" @click="audioFile(audio.filename)" v-for="audio in audioList" :key="audio.filename" :class='{ active: currentAudio === "audio-" + audio.filename }'>
                    <span class="mark"></span>
                    <div class="name">{{ audio.filename }}</div>
                    <SyncBadge :accuracy="audio.syncAccuracy" />
                </div>
                <div class="audio-empty" v-if="audioList.length === 0">No recordings yet</div>

                <div class="audio-add" v-if="isLoggedIn">
                    <router-link :to="`/tab/${tab.id}/edit/audio`">+ Add a YouTube video or audio file, and set its sync</router-link>
                </div>
            </div>

            <div class="practice-list list" v-if="showPracticePanel" ref="practicePanel">
                <div class="p-2 text-end list-header">
                    <font-awesome-icon :icon='["fas", "xmark"]' class="me-2 close" @click="showPracticePanel = false" />
                </div>
                <div class="p-3">
                    <div class="mb-2 fw-bold">Speed presets</div>
                    <div class="btn-group mb-2">
                        <button class="btn btn-outline-secondary btn-sm" @click="setSpeed(25)">25%</button>
                        <button class="btn btn-outline-secondary btn-sm" @click="setSpeed(50)">50%</button>
                        <button class="btn btn-outline-secondary btn-sm" @click="setSpeed(75)">75%</button>
                        <button class="btn btn-outline-secondary btn-sm" @click="setSpeed(100)">100%</button>
                    </div>
                    <div class="btn-group mb-3">
                        <button class="btn btn-outline-secondary btn-sm" @click="nudgeSpeed(-5)">-5%</button>
                        <button class="btn btn-outline-secondary btn-sm" @click="nudgeSpeed(5)">+5%</button>
                    </div>

                    <div class="mb-2 fw-bold">Progressive speed (loop practice)</div>
                    <div class="form-check form-switch mb-2">
                        <input class="form-check-input" type="checkbox" id="autoProgressToggle" v-model="autoProgress" />
                        <label class="form-check-label" for="autoProgressToggle">Increase speed each loop</label>
                    </div>
                    <div class="d-flex align-items-center flex-wrap gap-2 mb-2">
                        <label class="mb-0">Increment</label>
                        <input type="number" class="form-control form-control-sm" style="width: 80px" min="1" max="50" step="1" v-model.number="progressIncrement" />
                        <span>%</span>
                        <label class="mb-0 ms-2">Max</label>
                        <input type="number" class="form-control form-control-sm" style="width: 90px" min="20" max="1000" step="5" v-model.number="progressMax" />
                        <span>%</span>
                    </div>
                    <div class="mb-2 text-info">
                        Speed: {{ speed }}% &middot; Loops: {{ loopCount }}
                    </div>
                    <div class="mb-2 text-muted small">
                        Highlight bars, turn on <strong>Loop</strong> and <strong>Count in</strong>, then arm "Increase speed each loop".
                    </div>
                    <button class="btn btn-outline-secondary btn-sm" @click="resetProgress()">Reset</button>
                </div>
            </div>

            <!-- USE v-show, because youtube player is not vue  -->
            <div v-show='currentAudio.startsWith("youtube-") || currentAudio.startsWith("audio-")' class="player-container">
                <!-- Simple sync edit -->
                <div class="sync-offset ps-3 pe-3 p-2" v-if='syncMethod === "simple" && isLoggedIn && setting.showSyncOffset'>
                    Sync Offset: <input type="number" class="form-control" min="-100000" max="100000" step="0.1" v-model="simpleSyncSecond" /> s
                </div>

                <!-- Youtube Player -->
                <div v-show='currentAudio.startsWith("youtube-")'>
                    <div ref="youtube" class="player"></div>
                </div>

                <!-- Audio Player -->
                <audio ref="audioPlayer" class="player" controls v-show='currentAudio.startsWith("audio-")' hidden></audio>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
@import "../styles/vars.scss";

$toolbar-height: 78px;
$youtube-height: 200px;

// Light Score

.main {
    width: 95%;
    color: #d6d6d6;
    margin: 0 auto $toolbar-height auto;

    &.light {
        background-color: #f1f1f1;
        padding-top: 30px;

        h1,
        h2 {
            color: #333;
        }
    }
}

.tab-widget {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.tab-options {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px 8px;
    border-bottom: 1px solid rgba(128, 128, 128, 0.25);
}

// The score scrolls here (alphaTab's scrollElement), below the options, inside its widget
.tab-body {
    flex: 1;
    min-height: 0;
    display: flex;
}

.tab-scroll {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
}

.degree-toggle {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 6px;
    border: 0;
    border-radius: 6px;
    background: none;
    cursor: pointer;

    i {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        filter: grayscale(1);
        opacity: 0.4;
    }

    &.on {
        background: rgba(80, 160, 255, 0.16);

        i {
            filter: none;
            opacity: 1;
        }
    }
}

.yt-margin {
    width: 1px;
    height: $youtube-height !important;
}

.toolbar {
    backdrop-filter: blur(10px);
    border-bottom: 1px solid #3c3b40;
    position: fixed;
    bottom: 0;
    left: 0;
    width: 100%;
    z-index: 1000;

    .light & {
        background-color: rgba(33, 37, 41, 0.8);
    }

    &.auto-hide {
        transition: transform 0.3s;
        transform: translateY(calc(100% - 5px));

        &:hover {
            transform: translateY(0);
        }
    }

    // Allow horizontal scroll
    .scroll {
        padding: 8px 15px;
        display: flex;
        align-items: center;
        flex-grow: 4;
        column-gap: 10px;

        .btn-edit {
            flex-grow: 1;
            text-align: right;
        }

        .button,
        .btn {
            height: 44px;
            white-space: nowrap;
        }

        .btn-secondary {
            &.active {
                //background-color: lighten($primary, 10%);
            }
        }

        .close {
            cursor: pointer;
            &:hover {
                color: white;
            }
        }
    }

    .player-container {
        position: absolute;
        bottom: 100%;
        right: 0;
        display: flex;

        // align bottom
        align-items: flex-end;

        white-space: nowrap;

        .player {
            height: 180px;
        }

        .sync-offset {
            color: white;
            display: flex;
            align-items: center;
            background-color: $dark1;

            input {
                margin: 0 5px;
                background-color: #32393e;
                border: 1px solid #555b60;
                color: white;
            }
        }
    }
}

.youtube {
    margin-top: 20px;
}

h1 {
    text-align: center;
    font-size: 45px;
    font-weight: 300;
    line-height: 45px;
    word-break: break-word;
}

h2 {
    text-align: center;
    margin-bottom: 0;
}

$color: #32393e;
$padding: 20px;

.selector {
    .button {
        cursor: pointer;
        padding: 10px 15px;
        border-radius: 3px;
        background-color: $color;
        user-select: none;
        transition: background-color 0.2s;
        white-space: nowrap;

        &:hover {
            background-color: lighten($color, 10%);
        }
    }
}

.list {
    position: absolute;
    background-color: $color;
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
    backdrop-filter: blur(10px);
    border-radius: 3px;
    bottom: $toolbar-height;
    left: 15px;
    min-width: 400px;
    overflow: scroll;
    max-height: calc(100vh - 90px);

    // TODO: No matter how big it is, the tab cursor (z-index: 1000) is always on top of it for unknown reason.
    z-index: 1;

    .list-header {
        position: sticky;
        top: 0;
        background-color: $color;
        border-bottom: 1px solid darken($color, 5%);
    }

    .item {
        cursor: pointer;
        display: flex;
        align-items: center;
        border-bottom: 1px solid darken($color, 5%);

        &.active {
            background-color: lighten($color, 8%);
        }

        .name {
            flex-grow: 1;
            font-weight: bold;
            padding: $padding;
            height: 100%;
            border-right: 1px solid darken($color, 5%);

            &:hover {
                background-color: lighten($color, 2%);
            }
        }
    }
}

.track-list {
    .track {
        .list-button {
            background-color: lighten($color, 10%);
            border-right: 1px solid darken($color, 5%);
            padding: $padding;
            height: 100%;

            &:hover {
                background-color: lighten($primary, 5%);
            }

            &.active {
                background-color: lighten($primary, 8%);
            }
        }
    }
}

.audio-selector {
    position: relative;
}

.track-selector {
    position: relative;
}

.select-percentage {
    display: flex;
    align-items: center;
    gap: 4px;

    input {
        min-width: 90px;
        border: 0;
    }
}

.mobile {
    h1 {
        font-size: 20px;
    }

    h2 {
        font-size: 16px;
    }

    .list {
        width: 100%;
        left: 0;
    }

    .toolbar {
        .scroll {
            overflow-x: scroll;
        }

        .player-container {
            .sync-offset {
                display: none;
            }
        }
    }

    .speed {
        input {
            width: 100px;
        }
    }
}

.key-signature {
    position: absolute;
    margin-left: 30px;
}

// The Audio and Sync menu: grouped, with a marker for what is playing
.audio-list {
    min-width: 440px;
    overflow: auto;

    .audio-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;

        .audio-title {
            font-size: 0.95rem;
            font-weight: 700;
            letter-spacing: 0.02em;
        }

        .close {
            cursor: pointer;
            opacity: 0.6;

            &:hover {
                opacity: 1;
            }
        }
    }

    .audio-group {
        padding: 10px 14px 4px;
        font-size: 0.68rem;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        opacity: 0.55;
    }

    .item {
        gap: 10px;
        padding: 0 12px 0 14px;
        border-bottom: 0;
        border-left: 3px solid transparent;

        .mark {
            flex: none;
            width: 10px;
            height: 10px;
            border: 2px solid rgba(128, 128, 128, 0.6);
            border-radius: 50%;
        }

        .name {
            padding: 8px 0;
            border-right: 0;
            font-weight: 600;

            .sub {
                display: block;
                font-size: 0.72rem;
                font-weight: 400;
                opacity: 0.6;
            }
        }

        &.active {
            border-left-color: #4c8dff;
            background: rgba(76, 141, 255, 0.14);

            .mark {
                border-color: #4c8dff;
                background: #4c8dff;
            }
        }

        &:hover:not(.active) {
            background: rgba(128, 128, 128, 0.12);
        }
    }

    .audio-empty {
        padding: 6px 14px 8px 37px;
        font-size: 0.8rem;
        opacity: 0.55;
    }

    .audio-add {
        margin-top: 6px;
        padding: 10px 14px;
        border-top: 1px solid rgba(128, 128, 128, 0.25);
        font-size: 0.85rem;
    }
}

// The playback dock: one floating, rounded bar. Controls are quiet chips; what is switched on glows; Play leads.
.toolbar {
    pointer-events: none;
    border-bottom: 0;
    backdrop-filter: none;

    // The bar's empty margins let clicks through to the page; the dock and the menus that open from it take them
    .list,
    .player-container {
        pointer-events: auto;
    }

    .scroll {
        pointer-events: auto;
        width: fit-content;
        max-width: calc(100% - 24px);
        margin: 0 auto 12px;
        padding: 8px 10px;
        column-gap: 6px;
        border: 1px solid rgba(255, 255, 255, 0.09);
        border-radius: 22px;
        background: rgba(22, 24, 30, 0.78);
        backdrop-filter: blur(18px) saturate(1.4);
        box-shadow: 0 10px 34px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.05);
        font-size: 0.86rem;
    }

    .dock-sep {
        flex: none;
        width: 1px;
        height: 24px;
        margin: 0 6px;
        background: rgba(255, 255, 255, 0.12);
    }

    .scroll .button,
    .scroll .btn {
        height: 40px;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 0 14px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.05);
        color: rgba(255, 255, 255, 0.82);
        font-weight: 500;
        box-shadow: none;
        transition: background-color 0.15s, border-color 0.15s, color 0.15s, transform 0.1s, box-shadow 0.2s;

        &:hover {
            background: rgba(255, 255, 255, 0.11);
            color: #fff;
        }

        &:active {
            transform: scale(0.97);
        }
    }

    // The two menus open upwards: a small caret says so
    .scroll .selector .button::after {
        content: "";
        width: 6px;
        height: 6px;
        margin-left: 2px;
        border-top: 2px solid currentColor;
        border-right: 2px solid currentColor;
        transform: rotate(-45deg) translate(-1px, 1px);
        opacity: 0.55;
    }

    // Switches: a dot that lights, and a soft blue wash when on (the tick icon is replaced by the dot)
    .scroll .btn.btn-secondary {
        .fa-check {
            display: none;
        }

        &:not(.transport .btn):not([title])::before {
            content: "";
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: rgba(255, 255, 255, 0.25);
            transition: background-color 0.15s, box-shadow 0.2s;
        }

        &.active {
            border-color: rgba(96, 165, 255, 0.55);
            background: rgba(76, 141, 255, 0.2);
            color: #cfe2ff;

            &::before {
                background: #6aa8ff;
                box-shadow: 0 0 8px 1px rgba(106, 168, 255, 0.8);
            }
        }

        &.disabled {
            opacity: 0.35;
            pointer-events: none;
        }
    }

    // Transport: the icon buttons sit together as one segmented control
    .scroll .transport {
        display: inline-flex;
        gap: 0;

        .btn {
            width: 42px;
            padding: 0;
            justify-content: center;
            border-radius: 0;

            &:first-child {
                border-radius: 12px 0 0 12px;
            }

            &:last-child {
                border-radius: 0 12px 12px 0;
                border-left: 0;
            }
        }
    }

    .scroll > .btn[title="Forward a bar"] {
        width: 42px;
        padding: 0;
        justify-content: center;
    }

    // Play: the one bright thing
    .scroll .btn.btn-primary {
        min-width: 104px;
        justify-content: center;
        border: 0;
        border-radius: 999px;
        background: linear-gradient(135deg, #4c8dff 0%, #7a5cff 100%);
        color: #fff;
        font-weight: 700;
        letter-spacing: 0.02em;
        box-shadow: 0 4px 16px rgba(92, 120, 255, 0.45);

        &:hover {
            background: linear-gradient(135deg, #6199ff 0%, #8b70ff 100%);
        }

        &.active {
            box-shadow: 0 0 0 3px rgba(122, 92, 255, 0.28), 0 4px 18px rgba(92, 120, 255, 0.55);
        }
    }

    // Speed: a field inside a pill
    .scroll .select-percentage {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 40px;
        padding: 0 12px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.05);
        color: rgba(255, 255, 255, 0.6);
        white-space: nowrap;

        input.form-control {
            width: 58px;
            height: 28px;
            padding: 0 6px;
            border: 0;
            border-radius: 8px;
            background: rgba(255, 255, 255, 0.09);
            color: #fff;
            font-weight: 600;
            text-align: center;
        }
    }

    // Edit sits at the far end, quieter
    .scroll .btn-edit {
        margin-left: 6px;

        .btn {
            background: transparent;
            border-color: rgba(255, 255, 255, 0.14);
        }
    }
}

// Drill Dog
.drill-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px 14px;
    max-width: 1100px;
    margin: 6px auto 10px;
    padding: 8px 16px;
    border: 1px solid rgba(255, 159, 67, 0.35);
    border-radius: 12px;
    background: rgba(255, 159, 67, 0.08);
    font-size: 0.88rem;

    .cat {
        padding: 1px 12px;
        border-radius: 999px;
        background: rgba(255, 159, 67, 0.25);
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }

    .round b {
        font-size: 1.25rem;
        font-variant-numeric: tabular-nums;
    }

    .loops {
        margin-left: 10px;
        opacity: 0.65;
    }

    .how {
        flex-basis: 100%;
        text-align: center;
        opacity: 0.8;
    }
}

.toolbar .scroll .drill-bpm {
    gap: 4px;
    padding: 0 6px;

    .step {
        height: 28px;
        padding: 0 9px;
        border: 0;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.09);
        color: #fff;
        font-weight: 700;
        cursor: pointer;

        &:hover {
            background: rgba(255, 159, 67, 0.35);
        }
    }

    .unit {
        font-size: 0.72rem;
        opacity: 0.6;
    }
}

.drill-check-backdrop {
    position: fixed;
    inset: 0;
    z-index: 3000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(4px);
}

.drill-check {
    width: min(560px, 100%);
    padding: 22px 24px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 18px;
    background: #1d2026;
    color: #e8eaee;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
    text-align: center;

    h3 {
        margin: 0;
        font-size: 1.25rem;
        font-weight: 600;
    }

    h3 b {
        color: #ff9f43;
    }

    .sub {
        margin: 4px 0 16px;
        font-size: 0.8rem;
        opacity: 0.55;
    }

    .choices {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
    }

    .choice {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 14px 8px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 14px;
        background: rgba(255, 255, 255, 0.04);
        color: inherit;
        cursor: pointer;
        transition: transform 0.1s, background-color 0.15s, border-color 0.15s;

        .what {
            font-weight: 700;
        }

        .to {
            font-size: 0.78rem;
            opacity: 0.7;
        }

        &:hover:not(:disabled) {
            transform: translateY(-2px);
        }

        &.drop:hover {
            border-color: #ff6b6b;
            background: rgba(255, 107, 107, 0.14);
        }

        &.stay:hover {
            border-color: #e8a33d;
            background: rgba(232, 163, 61, 0.14);
        }

        &.level-up:hover {
            border-color: #3fb97a;
            background: rgba(63, 185, 122, 0.14);
        }
    }

    .skip {
        margin-top: 14px;
        border: 0;
        background: none;
        color: inherit;
        font-size: 0.78rem;
        opacity: 0.5;
        cursor: pointer;

        &:hover {
            opacity: 0.9;
        }
    }

    .after {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
        margin-top: 16px;
    }
}
</style>
