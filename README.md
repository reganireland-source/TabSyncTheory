<div align="center" width="100%">
    <img src="./frontend/public/icon.png" width="128" alt="TabSyncTheory" />
</div>

# TabSyncTheory

A self-hosted guitar/bass tab player that helps you understand **the theory behind the tab**, not just the fingering.

Open a tab and it shows you what is happening musically: the **key** (and where it changes), the **chord in every bar** with its
roman numeral, the **shapes** to play each chord, and the **role of every note**, coloured by its place in the chord and in the key, so a song can be
understood and not only memorised. It plays along with a real recording and keeps the **lyrics** in view.

## Standing on the shoulders of others

TabSyncTheory is a small layer of ideas on top of a great deal of other people's careful, generous work. **It would not exist without them**, and nearly everything
that makes it useful as a tab player is theirs:

| | Project | Author | What it is |
| --- | --- | --- | --- |
| 1 | [**alphaTab**](https://github.com/CoderLine/alphaTab) | Daniel Kuschny and contributors | The engine that reads, draws and plays the tab. The score you see is alphaTab's. |
| 2 | [**It's MyTabs**](https://github.com/louislam/its-mytabs) | [Louis Lam](https://github.com/louislam) | The self-hosted app: the server, the whole interface, the player, the synth, stem separation. |
| 3 | [**TabSync**](https://github.com/sarjeelbzaman-beep/TabSync) | [Sarjeel](https://github.com/sarjeelbzaman-beep) | Songsterr import, audio download, the automatic tab-to-audio sync engine, Guitar Pro export, practice tools. This project was begun from it. |
| 4 | **TabSyncTheory** | [Regan Ireland](https://github.com/reganireland-source) | The theory layer described below. |

If you want a great tab player, or a tab-to-audio syncer, **please use and support those projects directly**; this one is only worth running because they exist.
Everything this fork uses and the licence of each piece is in [**CREDITS.md**](./CREDITS.md).

---

## What TabSyncTheory adds

The goal is to bring theory into the practice loop, so that learning a song teaches something that carries over to the next one.

- **Widgets you switch on and off, in two layouts.** A row of icons across the top of the song page shows or hides each widget (Chords, Key, Colors, Next Lyric,
  Chord Shapes, Fretboard, Tab, Lyrics): vivid when on, dimmed when off. Drag them by their title, resize them from the corner. Each song has a **Learn** layout
  and a **Perform** layout, saved separately, and a widget you switch off returns to where it was when you switch it back on.
- **Chords.** The chord of every bar with its roman numeral, what is playing now and next, and the whole song as a chart that follows playback.
  Click a bar to jump there. Chords outside the key are marked. A *Simplify* option folds `Dsus4`/`D`-style decoration into one chord.
- **Chord names above the tab.** Written above the tab staff as in standard notation (numerals optional). Names worked out from the notes are **amber**; names the tab file itself prescribes keep the normal text colour.
- **Key, over time.** The current key with its scale degrees, and a list of key sections, so songs that **modulate** are shown honestly. A change between
  relative major and minor (same notes) is tagged and is not called a modulation. An optional **cross-check** consults the bass, keys and rhythm parts when a
  stretch (a solo, say) leaves the key unclear.
- **Colours with meaning.** By default the tab staff is coloured by each note's **degree in the key** and the note-name staff by its **role in the chord** (root, 3rd, 5th, 7th…); the Colors widget swaps either,
  using the same seven colours. On the home chord they agree note for note; on every other chord they differ, which is the lesson. A small **♭ or ♯** marks altered tones
  (a minor 3rd, a flat 7th). The *Colors* widget is the legend and lets you choose the scheme for each staff.
- **A note-name staff.** An optional second tab staff directly under the tab that shows the **note** (D, F♯, B♭) where the tab shows the fret number, spelled
  for the key, so you always know what you are playing. I could not find another tab or notation program that offers this, so it is built by a small, checked patch to alphaTab at build time (see [docs/THEORY.md](./docs/THEORY.md)).
- **Chord Shapes.** A scrolling "highway" showing the current and coming chords, each as an ordinary chord chart *and* as **shell voicings** on three
  adjacent strings (root position, 1st and 2nd inversion; D-G-B by default, shiftable up or down), with the role of each note colour-coded and written
  beneath. Generic voicings for the chord, since the tab already shows how the song plays it.
- **Parts.** The *Parts* button opens a dialog for choosing which track the tab shows, bar by bar. **Suggested** is worked out from the track names and what each guitar plays: it starts on the guitar that
  plays from the first bar, prefers a part called lead over rhythm, switches to a part called solo (or an unlabelled short run played higher up) for its bars, and ignores vocals, synths, bass and drums. Or write a
  **custom part** ("from bar 33 use the solo track, from bar 49 back to the lead"); any number can be saved for a song. Playback sound is unaffected: mute and solo tracks in the track list as before.
- **Fretboard.** The whole 24-fret neck in the song's key, every note a dot coloured by scale degree (the same colours as everywhere else), showing the **degree**, the
  **note name**, or **both**. A faint overlay marks the five **CAGED** shapes of the key (see below). The notes the selected track is playing right now are enlarged and lit while the rest dim, so you see the shape of what you are
  hearing against the scale. It uses the track's own tuning. The size is adjustable: **−/+** or the slider zoom in (up to 4×, keeping the neck's proportions) and the widget scrolls
  and follows the notes being played; **Fit** shows the whole neck, **Fill width** makes it as wide as the widget.
- **Concert pitch or shapes.** For a guitar tuned down (Eb, D standard...), keys and chords can be named two ways: **Shapes**, as a guitarist plays them as if the guitar
  were in standard tuning (G minor), or **Concert**, as they actually sound (F♯ minor). A switch on the top bar chooses, it always starts on Shapes, and the Key widget shows
  the other name beside it. It applies everywhere: Chords, Key, Fretboard, Chord Shapes, the chord names above the tab and the note-name staff. Only the gap between the
  tab's own declared tuning and standard (less any capo) is applied, once; songs in standard, open or drop tunings are not shifted.
- **Sync accuracy.** The audio sync engine (TabSync's, unchanged) already measures how well the tab's notes line up with the recording. That score is now saved with the
  sync and shown as a small *Sync good / fair / low* badge beside the Audio button, in the audio list and on the audio settings page. A sync set by hand shows no badge,
  because there is no measurement to report.
- **Sync options, side by side.** On each recording's audio page you choose how the tab follows it: *No sync*; *Simple* or *Advanced* set by hand; the original auto-sync's *one shift* or *shift and tempo*; *follow the music*, which matches the tab to the recording by the notes that sound and bends to follow a free-time intro or a band that drifts; or *follow the drums*, for a tab with a drum track, which finds the snare and kick in the recording and lines the tab's hits up with them bar by bar. "Measure every method" scores them all the same way on that recording (on the tab's snare and kick hits when it has drums, else its notes: the share that line up against what would by chance, drift between sections, spread), so the choice is informed. Each save is read back from the server and reported ("Sync approach loaded"). Auto-sync on a new download runs all of them and saves the best.
- **Chord shell shapes** are tinted by inversion (root blue, 1st amber, 2nd pink), the same wherever the shape sits, so they can be told apart at a glance while playing.
- **Lyrics.** Time-synced lyrics are fetched automatically, highlighted as the song plays (click a line to jump there, nudge the timing if it runs early or late), plus a
  large **Next Lyric** view that shows the current line and the next one to three (set with the stepper in its corner; the widget resizes and the ones around it move), for performing.

How these work, and where they are likely to be wrong, is written up in [**docs/THEORY.md**](./docs/THEORY.md). It is all heuristic: it reads a transcription, so it shows
its confidence and trusts your ear over its own.

---

## Screenshots

**The song page** — Learn and Perform layouts and the widget icons across the top; Chords, Key and Colors tiled beneath. (The Learn layout, with the default arrangement.)

![Layouts, widget icons, Chords, Key and Colors](docs/screenshots/widgets-top.png)

**Next Lyric, Chord Shapes and Fretboard** — the line being sung, the current and coming chords as chord charts and shell voicings, and the notes being played against the key.

![Next Lyric, Chord Shapes and Fretboard](docs/screenshots/widgets-performance.png)

**The fretboard, showing degree and note together** — playing notes enlarged and lit, the rest of the key dimmed behind them.

![Fretboard showing degrees and note names](docs/screenshots/fretboard.png)

**Tab with chord names, note-name staff and role colours** — chord names above the staff, the note-name staff underneath, notes coloured by their role in the chord, and the synced lyrics beside it.

![Tab with chord names, a note-name staff and colours, plus lyrics](docs/screenshots/tab-and-lyrics.png)

*The lyrics are blurred in these images on purpose: this repository does not contain or distribute any lyrics, and the app fetches them for you at runtime.*

These two are from TabSync and still show the app as it was; they are kept because the player and library are largely unchanged.

**Your library** — grouped by tuning, then artist, with tuning filters and a collapsible quick-access panel.

![TabSync home screen](docs/screenshots/home.png)

**The player** — tab, synced audio, loop/count-in practice controls, and per-track tone.

![TabSync player](docs/screenshots/player.png)

## Why

Tabs from Songsterr don't line up with the audio: the tab's BPM is rounded, so the recording drifts out of sync "bar by bar" — and fixing that by hand in Guitar Pro (dragging an audio track,
eyeballing drum spikes) is tedious. TabSync automates the whole loop.

## What TabSync added (all of this is Sarjeel's work)

- **Import from Songsterr** — paste a Songsterr URL; it fetches the per-track revision data and converts it to a tab (multi-track, drums, tempo map, sections, tunings).
- **Audio search + download, split by source** — search **Spotify** and **YouTube** side by side and download whichever you pick.
- **Automatic sync engine** — with two explicit actions:
  - **Simple Sync** — a single offset (best for the majority of tabs, whose tempo is correct).
  - **Advanced Sync** — tempo-scale correction + bounded per-bar drift correction (for tabs whose BPM is rounded/off).
  - Each result is **self-scored** against the audio's drum onsets and reported as a confidence (`good`/`fair`/`poor`).
- **Guitar Pro export** — download a single `.gp` with the audio embedded as a backing track and the sync points baked in; opens in Guitar Pro 8.
- **Realistic guitar tone** — drop an `.sf2`/`.sf3` SoundFont into `data/soundfonts/` (git-ignored) and pick it in _Settings → Guitar Tone_. Distorted/overdriven guitar tracks are re-pointed at its
  preset while every other instrument keeps the built-in Sonivox font.
- **Practice mode** — slow the audio + tab down together, loop a highlighted section with a count-in on each loop, and a **progressive speed builder** (e.g. start 50%, +5% every loop, up to a max).
- **Validation harness** — a per-bar residual report + waveform overlay image to see exactly how well a sync locks.

## What it inherits from It's MyTabs (Louis Lam's work)

Everything below is Louis Lam's original work, kept intact:

- Renders and plays **.gp, .gpx, .gp3–.gp5, .musicxml, .capx** tabs (via alphaTab)
- **MIDI synth** playback with per-track **mute / solo / volume**
- Upload and play **audio files** and **YouTube** videos
- **Demucs source separation** (bass / drums / guitar) + stem muting
- Cursor modes (follow / auto-scroll / bar highlight / off), note coloring, dark/light themes
- Share tabs with a public link, favorites, recent tabs
- Mobile-friendly UI

## Requirements

| Purpose                    | Needs                                                                                                                                                                 |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App (always)               | **[Deno](https://deno.land/) 2.4+**                                                                                                                                   |
| Songsterr import           | Deno only (outbound access to songsterr.com + its CDN)                                                                                                                |
| YouTube audio              | **`yt-dlp`** + **`ffmpeg`**                                                                                                                                           |
| Spotify audio              | **`spotdl`** (`pip install spotdl`) + `python` on PATH                                                                                                                |
| Auto-sync engine           | **Python 3.10+** with the worker's deps — run `deno task setup-sync` to create `sync/worker/.venv` and install `librosa`, `numpy`, `scipy`, `soundfile`, `matplotlib` |
| Lyrics                     | **`syncedlyrics`**, which `pip install spotdl` brings in. Install it into the worker venv (see below)                                                                |
| Stem separation (optional) | Demucs ONNX model (downloaded on demand)                                                                                                                              |

## Quick start (Windows)

```bat
:: from the repo root
start.bat
```

`start.bat` builds the frontend on first run (`deno task setup`) and launches the app at **http://localhost:47777**.

### Manual

```bash
# install deps + build the frontend
deno task setup

# set up the auto-sync worker's Python venv (one time)
deno task setup-sync

# run
deno task start
```

Then open http://localhost:47777.

> **No login / register:** this build has login disabled. There is a single implicit local user, so the app opens straight to your tabs — no account needed. The `/login` and `/register` routes simply
> redirect home.
>
> **Tool auto-detection:** `yt-dlp`, `ffmpeg`, `python`, and `spotdl` are located automatically even when they are not on `PATH` (per-user Python `Scripts`, winget links, scoop shims, bundled ffmpeg,
> …). Override any of them with the `YTDLP_PATH`, `FFMPEG_PATH`, `PYTHON_PATH`, or `SPOTDL_PATH` environment variables.

### macOS and Linux

`start.bat` is Windows-only, but the app itself is not. From the repo root:

```bash
deno task setup          # install dependencies and build the frontend
deno task setup-sync     # create the Python worker's venv (once)

# Spotify search/download and lyrics need spotdl (it brings in syncedlyrics) in that venv
sync/worker/.venv/bin/pip install spotdl

# Point the app at the venv, then run
PYTHON_PATH=$PWD/sync/worker/.venv/bin/python SPOTDL_PATH=$PWD/sync/worker/.venv/bin/spotdl deno task start
```

`yt-dlp` and `ffmpeg` can come from your package manager (for example `brew install yt-dlp ffmpeg` on a Mac). Rebuild the frontend (`deno task build-frontend`) and restart after
changing the interface.

### Desktop app (`TabSync.exe`)

Prefer a single double-clickable app? Build the Windows executable:

```bash
deno task build-binary
```

This builds the frontend and compiles everything into **`TabSync.exe`** — one file, no Deno install required. Double-click it: it starts the server, opens your browser, and keeps `data/` next to the
executable. Launching it again while it is already running just re-opens the app instead of starting a second server.

- Data lives in `data/` beside the `.exe` (override with `DATA_DIR`).
- The console window is hidden; a tray icon lets you reopen the app or quit it (right-click → _Quit TabSync_).
- Startup errors are written to `data/tab-sync-error.log` and shown in a dialog.
- Build with `TABSYSYNC_CONSOLE=1` set to keep the console for debugging.
- `start.bat` still works for running from source.

## How to use (the loop)

1. **Import a tab** — on the Home page, paste a **Songsterr URL** → _Import from Songsterr_.
2. **Get the audio** — open the tab → _Youtube & Audio files_ → the search box (pre-filled with artist + title) → pick a **Spotify** or **YouTube** result → _Download_. Auto-sync runs automatically
   afterwards.
3. **Sync it** — run **Simple Sync** first (most songs); if it drifts, use **Advanced Sync**. The toast tells you the confidence.
4. **Play it** — back on the tab, select the audio and press play. Use _Practice_ for slowed/looped/progressive-speed practice.
5. **(Optional) Guitar Pro** — click **Export .gp** in the audio view, then open it in Guitar Pro 8.

## Troubleshooting

### Songsterr import fails with a "human verification" message

Songsterr sometimes puts a network behind a reCAPTCHA "Quick check" (HTTP `429` with `X-Gate: challenge`); the importer cannot solve that automatically.

1. Open the song on [songsterr.com](https://www.songsterr.com) in your browser and complete the check.
2. Try the import again.
3. If it still fails, open DevTools → **Network** → any `songsterr.com` request → **Request Headers** → copy the full `Cookie` value, and set it as `SONGSTERR_COOKIE` in a `.env` file next to the app
   (or as an environment variable). The importer will send that cookie with its Songsterr requests.

Switching networks (e.g. a phone hotspot or VPN) also clears the gate.

## Where files live

Everything is stored under `data/` (git-ignored):

```
data/
├─ tabs/<id>/            one folder per song (id = the number in /tab/<id>)
│  ├─ tab.gp             the tab
│  ├─ <name>.mp3         the audio (and separated stems *.{bass,guitar,drums}.ogg)
│  ├─ config.json        title, artist, audio list + sync points
│  ├─ lyrics.json        the lyrics found for the song, and your timing offset
│  └─ layout.json        where this song's widgets sit
├─ config.db             app database (users/sessions)
└─ config.json           app auth secret
```

## How the sync engine works

`sync/worker/analyze.py` (Python + librosa) aligns a tab's timeline to the audio:

1. **Simple** — assume the tab tempo is correct (scale = 1.0); find the single offset that puts the most of the tab's **drum hits onto the audio's onset peaks**. The offset is found by FFT
   cross-correlation of the peak mask against the tab's onset train (directly optimising the hit rate), then refined to 1 ms.
2. **Advanced** — search the tempo scale near 1.0 and add a bounded, _smoothed_ per-bar drift correction (anchors are estimated independently and median-filtered, so it follows tempo rounding without
   a cumulative runaway).
3. **Choosing** — auto mode picks between the two with a **held-out hit-rate test**: both models are fitted on 3/4 of the onsets and scored on the remaining 1/4, so advanced's extra parameters only
   win if they generalise to unseen onsets. (A higher raw correlation alone is not trusted.)
4. **Confidence** — each result is scored (hit-rate z-score vs. a random-offset baseline) and returned as `good`/`fair`/`poor`.

Design notes:

- Drums are preferred as the reference (de-duplicated so chords/grace notes don't over-weight a beat); note onsets and finally bar starts are the fallbacks.
- Without an isolated drums stem, percussive content is emphasised before onset detection.
- librosa's BPM estimate is _not_ trusted for the scale (it octave-errors); the search is anchored at 1.0.
- Per-bar drift is bounded to ±½ beat (and ≤ 600 ms) per window.
- The engine returns diagnostics (`heldOutHitRate`, `driftRangeMs`, `detectedPeaks`, …) so a sync can be audited.

(The tab-to-audio sync engine is TabSync's work. A fuller write-up of it is in [SYNC_ENGINE.md](./SYNC_ENGINE.md).)

## Development

```bash
deno task setup          # install and build
deno task dev            # hot-reloading development server
```

The theory code is plain TypeScript with no browser or alphaTab dependency, and is tested:

```bash
cd frontend
deno test --no-check src/theory
```

(The repository's root `deno test` deliberately skips `frontend/`.)

## Project layout

```
backend/                Deno/Hono server (It's MyTabs)
  songsterr/            Songsterr → alphaTab → .gp importer (TabSync, ported from songsterr-downloader)
  audio-import.ts       YouTube (yt-dlp) + Spotify (spotdl) search/download (TabSync)
  sync/auto-sync.ts     orchestrates the Python sync worker (TabSync)
  export-gp.ts          unified .gp export, audio + sync points (TabSync)
  lyrics.ts             finding and storing synced lyrics (TabSyncTheory)
  layout.ts             each song's widget layout (TabSyncTheory)
sync/worker/            Python: analyze.py (sync engine), validate.py (harness), spotify_search.py (TabSync); fetch_lyrics.py (TabSyncTheory)
frontend/               Vue 3 + alphaTab UI (It's MyTabs)
  src/theory/           key, chord, role and chord-shape analysis, with tests (TabSyncTheory)
  src/widgets/          the widget registry and default layout (TabSyncTheory)
  src/components/       the widgets: Chords, Key, Colors, Chord Shapes, Next Lyric, Lyrics, the switch bar (TabSyncTheory)
  vite-plugin-tab-note-names.ts   the build-time alphaTab patch for the note-name staff (TabSyncTheory)
docs/THEORY.md          how the theory features work
CREDITS.md              everyone and everything this builds on
```

## Credits

TabSyncTheory stands on:

- **[alphaTab](https://github.com/CoderLine/alphaTab)** by Daniel Kuschny and contributors: tab rendering, parsing, playback and the Guitar Pro writer. *(MPL-2.0)*
- **[It's MyTabs](https://github.com/louislam/its-mytabs)** by **Louis Lam**: the application, player, interface, synth and stem separation. *(MIT)*
- **[TabSync](https://github.com/sarjeelbzaman-beep/TabSync)** by **Sarjeel**: the Songsterr importer, audio acquisition, sync engine, Guitar Pro export and practice tools. *(MIT)*
- **[songsterr-downloader](https://github.com/Metaphysics0/songsterr-downloader)** by Metaphysics0: the Songsterr → alphaTab conversion the importer is ported from. *(MIT)*
- **[grid-layout-plus](https://github.com/qmhc/grid-layout-plus)** (qmhc) for the widget grid, **[syncedlyrics](https://github.com/rtcq/syncedlyrics)** (Momo) and
  **[LRCLIB](https://lrclib.net)** for synced lyrics, and **Krumhansl and Kessler** (1982) for the key profiles. The idea of note names in place of fret
  numbers is Gary Willis's ("Alpha Tab").
- **[spotdl](https://github.com/spotDL/spotify-downloader)**, **[yt-dlp](https://github.com/yt-dlp/yt-dlp)**, **[FFmpeg](https://ffmpeg.org/)**,
  **[librosa](https://librosa.org/)** and **[Demucs / HTDemucs](https://github.com/facebookresearch/demucs)** power the audio side.

The complete list, with authors and licences, is in [**CREDITS.md**](./CREDITS.md). Thank you to all of them.

## Please note

TabSyncTheory is an independent hobby project and is **not affiliated with** Songsterr, Spotify, YouTube, Guitar Pro or any other service it works with. Songs, tabs, recordings and
lyrics belong to their artists and rights holders; **this repository contains none of them.** They are fetched on your own machine, kept in your local `data/` folder, and are meant for
your own practice. Please respect the terms of those services and the people who made the music.

## License

This project is released under the **MIT License**, inherited from _It's MyTabs_ (the copyright notice in [LICENSE](./LICENSE) is kept as the licence requires).
TabSync and this fork are likewise MIT. Third-party components keep their own licences. Notably, alphaTab is MPL-2.0; see [CREDITS.md](./CREDITS.md).
