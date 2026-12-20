# Sync review: how the audio is kept in step with the tab, and where it drifts

A read of every piece that decides where the cursor sits against the recording, with measurements on the five songs in this library.
The sync engine, the Songsterr import and the player are other people's work (see CREDITS.md); this is a review of their approach, not a criticism of it.

## How it works today

1. **Tab side** (`backend/songsterr/timeline.ts`). alphaTab generates the tab's MIDI, giving every note's time in ms through the tempo map, and the start of every bar.
2. **Audio side** (`sync/worker/analyze.py`). librosa finds onsets in the recording (the drums stem if separation was run, else a percussive-filtered mix).
3. **Match.** The tab's drum onsets (or all note onsets when there are fewer than 8 drum hits) are slid against the audio onsets:
   - *Simple*: one offset, tempo scale fixed at 1.0, found by FFT correlation then refined to 1 ms.
   - *Advanced*: also searches a tempo scale within ±3 %, then adds a per-bar correction from 8-bar windows, each judged on its own, median-filtered, interpolated, and capped at half a bar.
   - *Auto*: picks advanced only if it wins a held-out test by 2 %.
4. **Output.** One sync point per bar (`\sync bar 0 ms`) stored with the audio. alphaTab interpolates linearly between them.
5. **Songsterr exact** (`video-points.ts`, `reference-sync.ts`). For tabs imported from Songsterr, Songsterr's own per-measure timestamps for a chosen video are used directly: no analysis, and repeats are handled (`performedBars`, `occurrence`).
6. **Playback** (`Tab.vue`). The `<audio>` element or the YouTube player is the clock. Its time is pushed to alphaTab every 50 ms (`updatePosition`), and alphaTab maps it to a tick through the sync points.

## What I measured

`sync/worker/accuracy.py` checks a saved sync against the recording. For every tab onset it finds the nearest audio onset after mapping through the saved sync points. It reports the median lead or lag (**bias**), how tightly the errors cluster (**spread**), and how much the typical error changes between 8-bar sections (**drift**).

| Song | Sync | Hit rate (30 ms) | Spread | Drift between sections |
|---|---|---|---|---|
| Last Goodbye | auto, advanced | 0.68 | 19 ms | 47 ms |
| stupid song | auto, advanced | 0.76 | 14 ms | 39 ms |
| May Ninth | simple | 0.30 | 45 ms | 104 ms |
| Estranged | auto, advanced | 0.22 | 54 ms | 112 ms |
| Yellow Ledbetter | advanced (2 bars past the audio's end) | 0.24 | 54 ms | 86 ms |

Songs with a real drum kit and a steady click lock to about ±20 ms. The ballads and the live-feel recordings sit 50 to 110 ms loose and wander, which is the drift you can hear.

Refining with a smooth path (below), judged on onsets that were **not** used to fit it:

| Song | Hit rate before → after | Drift before → after |
|---|---|---|
| May Ninth | 0.31 → 0.72 | 108 → 15 ms |
| Last Goodbye | 0.70 → 0.72 | 52 → 19 ms |
| stupid song | 0.74 → 0.80 | 41 → 18 ms |
| Yellow Ledbetter | 0.26 → 0.39 | 93 → 71 ms |
| Estranged | 0.24 → 0.30 | 99 → 110 ms |

So refining is a real gain on three songs, a small one on one, and no gain on Estranged, where it also hits its 800 ms cap, a sign it is snapping to the wrong beat.

## Findings

### Accuracy of the audio-to-tab match

1. **The score is a step function.** `hit_rate` counts an onset as a hit within ±50 ms, so every offset in a 100 ms window scores the same and `refine_offset` takes the first best one. The 1 ms refinement is therefore not 1 ms accurate: it can sit up to about 50 ms off the true centre. A smooth score (onset strength summed at the mapped positions, or the median residual of near hits) has a single clear peak. The refine step in `accuracy.py` uses onset strength for this reason.
2. **One straight line cannot follow a live band.** Advanced mode fits a single tempo scale plus anchors. Real recordings speed up and slow down by a few percent, and the offset between tab and audio changes by seconds over a song. Anchors are searched only within half a bar of the global line, so once the error passes that they cannot follow it. Each anchor is also independent of its neighbours, so a noisy window moves alone.
3. **Simple sync fits the middle and is wrong at both ends.** It maximises the number of hits over the whole song, so on a drifting recording it picks the offset that suits the largest cluster. Auto picks simple unless advanced wins by 2 %, which is easily missed with a 50 ms tolerance.
4. **The held-out test is not independent.** `ref_ms` is split by taking every 4th onset, so the held-out onsets sit between fitted ones. A drift model that merely interpolates nearby anchors looks good. Judge on contiguous sections (blocked folds), or as `accuracy.py` does on alternate onsets with a smooth model that cannot memorise.
5. **The confidence score flatters the fit.** The z-score compares the best of thousands of offsets with a random offset. The best is picked from that same set, so it is optimistic, and it describes the whole song at once. It cannot show that bars 80 to 100 are 200 ms out. The badge says "good" for Last Goodbye at z 4.9, while its sections still differ by 47 ms.
6. **Onset detection has a built-in lag.** librosa's `onset_detect` reports the frame where onset strength peaks, at 512-sample hops (23 ms) with a 2048-sample window, with no `backtrack`. The peaks land a little after the true attack, and the tab's onsets are exact. This adds a constant bias to every sync. It is invisible to the score because correlation absorbs it into the offset, but it moves the cursor late.
7. **The reference onsets are all notes when there are few drums.** Without a drum track, every note of every instrument in the tab is a reference, including ones that are not in the recording. A single guitar strum is also many onsets.
8. **A ±3 % tempo scale limit.** Songs with a tab BPM off by more than 3 %, or a half-time or double-time tab, can only fail. Candidates at ×0.5, ×2, ×2/3 and ×3/2 are cheap to try.

### Repeats

9. **Auto-sync ignores repeats.** `extractTimeline` writes `performedBars` (repeat-unfolded) but `analyze.py` and `toAdvancedSync` use `bars` (notated) and always write occurrence 0. For a tab with repeat signs, note onsets are in performed time while the bar starts are in notated time, so the per-bar drift and all sync points after the first repeat are wrong. Songsterr exact sync handles this correctly. None of the five songs here has repeats, so this has not shown up, but it will on the first one that does.

### Playback

10. **The clock is sampled, not interpolated.** The cursor position is pushed every 50 ms from `audio.currentTime`, and from the YouTube iframe's `getCurrentTime()`, which updates far less often than that. The cursor steps rather than flows, and sits up to 50 ms (YouTube: a few hundred) behind. Fix: take one clock reading, then advance it with `performance.now()` and a rate, and correct only when the two disagree by more than about 40 ms.
11. **No output latency compensation.** Bluetooth speakers add 150 to 250 ms; `AudioContext.outputLatency` is available and is not used. There is a manual offset box (0.1 s steps), but nothing for a small constant error. It should have 10 ms steps and nudge keys.
12. **Sync points are re-applied around mode switches.** The code switches to the synthesizer, applies sync points, switches back, then applies them again after `pause()`. The comments call it a workaround. It works, but it is fragile if anything else touches the player at the same moment.

### Songsterr exact sync

13. **Its accuracy is only as good as the match.** It is accepted when the number of points is within one of the tab's bars. A different revision of the tab with the same bar count would pass and be wrong. A final check against the audio (this module's report) would catch it.
14. **Songsterr's API answered 403 from this environment**, so I could not use its timestamps as ground truth for the other songs. Both exact sync and the benchmark below depend on that access.

## What is new: the sync accuracy module

- `sync/worker/accuracy.py` (analysis, never changes anything on its own):
  - `report`: bias, spread, drift, bars placed after the audio ends, per-section and per-bar errors, and a verdict in plain words.
  - `refine`: re-estimates each bar's position as a smooth path (Viterbi over small nudges, with a price for changing between neighbouring windows), scored by onset strength rather than a hit window, and judged on held-out onsets.
- Settings it exposes (all in `PARAMS`): `tolerance`, `window`, `maxshift`, `smooth`, `step`, `holdout`.
- `backend/sync/accuracy.ts` and two routes:
  - `GET /api/tab/:id/audio/:filename/sync-accuracy?tolerance=…`
  - `POST /api/tab/:id/audio/:filename/sync-refine?window=…&apply=1`

  Refinement is only saved with `apply=1`.

## Recommended next steps, in order of payoff

1. **Show the report beside the audio** (a settings panel with the per-section chart, the verdict, and sliders for the parameters above), with **Refine** as a preview you accept or discard, and a warning when the held-out gain is small or the nudge reaches its cap.
2. **Use a smooth score and blocked folds** in `analyze.py` (findings 1, 3, 4): it makes auto choose better and makes the badge honest.
3. **Handle repeats in auto-sync** (finding 9) by mapping onsets and bars through `performedBars`.
4. **Subtract the onset detector's lag** (finding 6) or detect with `backtrack`.
5. **Interpolate the playback clock** and use `outputLatency` (findings 10, 11).
6. **Use more of the recording than the drums**: a bass or full-mix chroma alignment (dynamic time warping against the tab) follows tempo wander where drum onsets are weak, which is the ballad case.
7. **Build a benchmark from your library.** Songs imported from Songsterr whose exact sync works are ground truth: run auto-sync on them and compare bar by bar. More songs, especially live recordings and ballads, make this much more informative, and a few with repeat signs would let me test finding 9.

## Follow the drums (added after Nightrain)

Nightrain is a steady 4/4 rock song and scored "low", which exposed two problems.

1. **The measure was too easy to pass by luck.** A busy song has a note every 100 ms, so a 30 ms window catches about a third of its onsets whatever the sync. "Do nothing" scored the same as a sync that was 100 ms out. With a drum track, every method is now judged on the tab's **snare and kick hits** only, each against a snare or kick peak found in the recording (`sync/worker/drum_sync.py`, `Drums.measure`). Doing nothing scores exactly chance on it (0.376 against 0.375 on Nightrain), so the lift above chance means something.
2. **The old methods fit every onset, hi-hats included.** The warp also tracks the notes' pitches, which wander on a distorted guitar. The drum method finds the snare (2.5 to 9 kHz) and kick (35 to 130 Hz) in the audio, fits a line to the tab's hits, then refines bar by bar on those alone.

What did not work, and why it is not in the code:
- Letting the drums choose the global line on their own. A repeating loop fits as well a few beats or bars away, and "stupid song" landed six beats off.
- Voting with the notes of the other instruments, or with where the drums come in and drop out: both added noise.
- So the general engine's line decides which bar is which, and the drums only place it to the millisecond (a quarter second and about 1% tempo either side). Several lines are refined and the one that fits the drums best is kept.

A drum fit is only offered when it lifts above chance by at least 0.25 on hits it was not fitted to. Where guitars muddy the snare and kick (stupid song, Yellow Ledbetter, Estranged, Angie) it is left out and the other methods are judged on all onsets as before.

| Song | Best before (drum-hit hit rate) | Follow the drums |
|---|---|---|
| Nightrain | 0.49 (engine advanced) | 0.84 |
| The Darkness | 0.64 (one shift) | 0.94 |
| Last Goodbye | 0.65 | 0.93 |
| May Ninth | 0.48 | 0.82 |
| Brothers in Arms | 0.43 | 0.78 to 0.86 |

## Sync choices that did not stick

Three ways a chosen sync could be undone, now closed:
- An automatic sync that was still measuring (about a minute) saved its result after a newer choice. It now compares what is saved when it finishes with what was saved when it started, and leaves a newer choice alone.
- The Simple tile's seconds box was filled in once when the picker opened. The picker now follows the saved sync.
- The song page saved the sync it had loaded whenever the offset watcher fired, which could undo a sync saved from another window. It now reads the server first and refuses to overwrite a different one, and says so when it is brought back to the front.

Every save is also read back from the server, tried once more if it did not stay, and reported in the picker ("Sync approach loaded: Follow the drums").
