/// <reference lib="dom" />
/**
 * Custom count-in.
 *
 * alphaTab only implements count-in natively for the synthesizer (MIDI) player.
 * For external audio sources (audio files, YouTube, backing tracks) the count-in
 * is silent and playback starts immediately, so we play our own metronome
 * count-in here, synthesized live with the Foley sound library.
 */
import { play as foleyPlay } from "@foleyjs/core";

export interface CountInOptions {
    /** Beats per minute of the count-in (already adjusted for playback speed) */
    bpm: number;
    /** Number of beats to play (usually the time signature numerator) */
    beats: number;
    /** Called once the count-in finished and playback should start */
    onFinished: () => void;
}

type PlayFn = (beatIndex: number, totalBeats: number) => void;

/**
 * Create a count-in engine. The play function is injectable so tests can
 * substitute a fake instead of the Foley Web Audio library.
 */
export function createCountIn(playFn?: PlayFn) {
    return new CountIn(playFn);
}

/** Lead time before the first click, so nothing is lost to the audio engine waking up */
const LEAD_SECONDS = 0.15;

let audioContext: AudioContext | null = null;
function getAudioContext(): AudioContext | null {
    try {
        audioContext ??= new AudioContext();
        if (audioContext.state === "suspended") {
            void audioContext.resume();
        }
        return audioContext;
    } catch {
        return null;
    }
}

/** One click at a time on the Web Audio clock: an accent on the first beat, the last a fifth above the root */
function scheduleClick(ctx: AudioContext, when: number, beatIndex: number, totalBeats: number) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = beatIndex === totalBeats - 1 ? 1318.5 : beatIndex === 0 ? 987.8 : 880;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.6, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
    osc.connect(gain).connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.09);
}

class CountIn {
    private timer: ReturnType<typeof setTimeout> | null = null;
    private beatTimers: ReturnType<typeof setTimeout>[] = [];
    private countingIn = false;
    private playFn: PlayFn | undefined;

    /** With no play function given, the clicks are scheduled on the Web Audio clock (exact), not with timers */
    constructor(playFn?: PlayFn) {
        this.playFn = playFn;
    }

    get isCountingIn(): boolean {
        return this.countingIn;
    }

    /**
     * Play one bar of count-in beats, then invoke `onFinished`.
     */
    async start(options: CountInOptions): Promise<void> {
        if (this.countingIn) {
            return;
        }

        const beatMs = 60000 / options.bpm;

        this.countingIn = true;
        this.beatTimers = [];

        const ctx = this.playFn ? null : getAudioContext();
        if (ctx) {
            const start = ctx.currentTime + LEAD_SECONDS;
            for (let i = 0; i < options.beats; i++) {
                scheduleClick(ctx, start + (i * beatMs) / 1000, i, options.beats);
            }
            this.timer = setTimeout(() => {
                this.timer = null;
                this.countingIn = false;
                options.onFinished();
            }, LEAD_SECONDS * 1000 + options.beats * beatMs);
            return;
        }

        const play: PlayFn = this.playFn ?? ((beatIndex, totalBeats) => {
            foleyPlay("ping", { pitch: beatIndex === totalBeats - 1 ? 7 : 0 });
        });
        for (let i = 0; i < options.beats; i++) {
            this.beatTimers.push(
                setTimeout(() => {
                    try {
                        play(i, options.beats);
                    } catch {
                        // audio errors must not break the count-in timing
                    }
                }, i * beatMs),
            );
        }

        this.timer = setTimeout(() => {
            this.timer = null;
            this.countingIn = false;
            this.beatTimers = [];
            options.onFinished();
        }, options.beats * beatMs);
    }

    /**
     * Cancel a pending count-in (e.g. the user paused before it finished).
     * The already-scheduled pings are cleared too so a quick restart does not
     * leave the previous count-in sounding on top of the new one.
     */
    cancel(): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        for (const timer of this.beatTimers) {
            clearTimeout(timer);
        }
        this.beatTimers = [];
        this.countingIn = false;
    }
}

export const countIn = createCountIn();
