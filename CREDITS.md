# Credits

TabSyncTheory is a small layer of ideas on top of a great deal of other people's careful, generous work. It would not
exist without any of the projects below, and it is only possible because their authors chose to share their work
openly. Thank you.

If something here is missing, wrong, or you would like it credited differently, please
[open an issue](https://github.com/reganireland-source/TabSyncTheory/issues) and it will be fixed.

## The lineage

This repository is a fork of a fork, and each step did the hard part of its own layer:

| | Project | Author | Licence | What it gave this one |
| --- | --- | --- | --- | --- |
| 1 | [**alphaTab**](https://github.com/CoderLine/alphaTab) | Daniel Kuschny ([Danielku15](https://github.com/Danielku15)) and contributors | MPL-2.0 | Everything about reading, drawing and playing a tab: rendering, the score model, the synth and playback cursor, the Guitar Pro reader and writer, and the backing-track and sync-point model. The score you see is alphaTab's. |
| 2 | [**It's MyTabs**](https://github.com/louislam/its-mytabs) | [Louis Lam](https://github.com/louislam) | MIT | The self-hosted application itself: the server, the whole web interface, the player, per-track mute/solo/volume, audio and YouTube playback, Demucs source separation, sharing, themes and the mobile layout. |
| 3 | [**TabSync**](https://github.com/sarjeelbzaman-beep/TabSync) | Sarjeel ([sarjeelbzaman-beep](https://github.com/sarjeelbzaman-beep)) | MIT | The Songsterr importer, Spotify and YouTube audio search and download, the automatic tab-to-audio sync engine and its validation harness, Guitar Pro export with embedded audio, the realistic guitar tone option, and the practice tools (slow-down, loops with count-in, progressive speed). This fork was begun from it. |
| 4 | **TabSyncTheory** (this repository) | [Regan Ireland](https://github.com/reganireland-source) | MIT | The theory layer: key and chord analysis, chord shapes, note roles and colours, the note-name staff, lyrics widgets, and the widget layout. |

The [Songsterr](https://www.songsterr.com) importer in TabSync is itself ported from
[**songsterr-downloader**](https://github.com/Metaphysics0/songsterr-downloader) by Metaphysics0 (MIT).

## Ideas

- **Key profiles.** Carol L. Krumhansl and Edward J. Kessler, *Tracing the dynamic changes in perceived tonal
  organization in a spatial representation of musical keys*, Psychological Review 89 (1982). The key detection is built on
  their probe-tone profiles.
- **Note names in place of fret numbers.** The idea is the bass teacher Gary Willis's ("Alpha Tab"), and the MuseScore
  community discussed it at length ([one](https://musescore.org/en/node/280348),
  [two](https://musescore.org/en/node/280246)) long before this was built.
- **Template matching and Viterbi smoothing** for chords and keys are standard techniques from music-information
  retrieval; the implementation here is a small, readable version of them.
- **The seven-colour scale-degree scheme** follows the convention used on fretboard charts.

## Software this project uses

### Application

| Project | Licence | Used for |
| --- | --- | --- |
| [Deno](https://deno.com) | MIT | The runtime |
| [Hono](https://hono.dev) (Yusuke Wada and contributors) | MIT | The web server |
| [Vue 3](https://vuejs.org), [Vue Router](https://router.vuejs.org), [Vite](https://vite.dev) (Evan You and contributors) | MIT | The interface and its build |
| [@coderline/alphatab-vite](https://github.com/CoderLine/alphaTab) | MPL-2.0 | Bundling alphaTab and its worker |
| [grid-layout-plus](https://github.com/qmhc/grid-layout-plus) (qmhc) | MIT | The draggable, resizable widget grid |
| [Bootstrap](https://getbootstrap.com), [BootstrapVueNext](https://github.com/bootstrap-vue-next/bootstrap-vue-next) | MIT | Interface components |
| [Font Awesome Free](https://fontawesome.com) | Icons CC BY 4.0, code MIT | Icons |
| [Foley](https://github.com/eakbulut/foley) (eakbulut) | MIT | Sound effects (count-in) |
| [Zod](https://zod.dev) (Colin McDonnell) | MIT | Validation |
| [SONiVOX EAS soundfont](https://musical-artifacts.com/artifacts/1517) (Sonic Network, Inc.; from the Android Open Source Project) | see the bundled `soundfont/README.md` | The built-in General MIDI sounds |

### Audio, sync and lyrics (the Python worker and tools)

| Project | Author | Licence | Used for |
| --- | --- | --- | --- |
| [librosa](https://librosa.org) | the librosa team (Brian McFee and others) | ISC | Onset detection for the sync engine |
| [NumPy](https://numpy.org), [SciPy](https://scipy.org), [soundfile](https://github.com/bastibe/python-soundfile), [Matplotlib](https://matplotlib.org) | their respective teams | BSD-style | Signal processing, audio I/O and the validation plots |
| [syncedlyrics](https://github.com/rtcq/syncedlyrics) | Momo ([rtcq](https://github.com/rtcq)) | MIT | Finding time-synced lyrics |
| [LRCLIB](https://lrclib.net) | tranxuanthang and contributors | open API | One of the lyric sources, through syncedlyrics |
| [spotDL](https://github.com/spotDL/spotify-downloader) | the spotDL team | MIT | Spotify search and audio matching (it also installs syncedlyrics) |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | the yt-dlp team | Unlicense | Downloading audio |
| [FFmpeg](https://ffmpeg.org) | the FFmpeg team | LGPL/GPL | Audio conversion |
| [Demucs / HTDemucs](https://github.com/facebookresearch/demucs) | Meta AI Research (Alexandre Défossez and others) | MIT | Source separation (bass, drums, guitar stems) |

## Licensing notes

- This repository is released under the **MIT License**, inherited from It's MyTabs, and the copyright notice in
  [`LICENSE`](./LICENSE) is retained as the licence requires. TabSync and this fork are likewise MIT.
- **alphaTab is MPL-2.0**, a file-level licence. TabSyncTheory does not copy alphaTab into this repository, but its
  build patches alphaTab 1.8.4 to add the note-name staff (see
  [`frontend/vite-plugin-tab-note-names.ts`](./frontend/vite-plugin-tab-note-names.ts)). That one file contains every
  change, as exact text replacements, so the modified alphaTab can be reproduced from the unmodified package. Please
  support alphaTab directly; the staff is only possible because of how well it is built.
- Each dependency keeps its own licence. The tables above reflect the packages as installed; check a project's own
  repository for the authoritative terms.

## Not affiliated

TabSyncTheory is an independent hobby project. It is **not affiliated with or endorsed by** Songsterr, Spotify,
YouTube, Guitar Pro (Arobas Music), Musixmatch, or any of the services whose public interfaces its tools talk to. Their
names belong to their owners.

Songs, tabs, recordings and lyrics belong to their artists, writers and rights holders. **This repository contains none of
them.** Tabs, audio and lyrics are fetched on your own machine, at your request, stored in your local `data/` folder
(which is git-ignored), and meant for your own practice. Please respect the terms of the services involved and the rights of
the people who made the music.
