# How the theory features work

TabSyncTheory reads the tab it is showing and works out what is going on musically: the **key** (and where it
changes), the **chord** in each bar, the **role** of every note, and the **shapes** to play a chord with. This page
explains how, and where it is likely to be wrong. All of it is ordinary, readable code in
[`frontend/src/theory/`](../frontend/src/theory), with tests next to it.

None of this is ground truth. It is a set of well-known, deliberately simple methods, applied to whatever the tab
contains, and a tab is only a transcription (often a rough one). The widgets show their confidence, and anything
uncertain is dimmed. When it disagrees with your ear, trust your ear, and please
[tell us](https://github.com/reganireland-source/TabSyncTheory/issues) about the case.

## What it analyses

Every pitched part in the file is analysed together, not just the track on screen, because the bass and rhythm
parts are the best evidence for the harmony. Drums are skipped. Each part is classed as **backing** (bass, keys,
strings, rhythm guitar: anything chordal) or **melody** (vocals, solos, single-note lines), from what it plays
(chords, a low register) and then its name. A lead guitar that strums chords still counts as a lead.

## Key detection (`key.ts`)

1. Every bar gets a 12-bin pitch-class histogram (how much of each of C, C♯ … B sounds in it).
2. Each bar is scored against all 24 major and minor keys with the
   [Krumhansl–Kessler](#sources) key profiles (Pearson correlation), using a window of three bars either side so a
   single odd bar cannot flip the answer.
3. The best path through the whole song is found with a Viterbi search that charges for every key change. A song
   therefore only "modulates" when the evidence is sustained. Changing between **relative** major and minor (D major
   and B minor share all their notes) costs extra, because telling them apart is genuinely hard.
4. Sections shorter than six bars are absorbed into a neighbour, and each border is then moved to the bar that
   splits the notes best.
5. Each section reports a confidence (how clearly its key beats the runner-up). A change between relative keys is
   tagged *relative, same notes* and is not counted as a modulation.

**Cross-check.** A guitar solo says little about the key. When a stretch is unclear, the backing parts get an
equal vote on it. Clear stretches are never second-guessed. This is a per-song setting in the Key widget.

*Limits:* a song that wanders between relative keys can be called either; very short modulations are smoothed
away on purpose; the key signature stored in the file is only shown for comparison (it is often just left at C major).

## Chord detection (`chords.ts`, `analyze.ts`)

A chart gives a bar **one chord, or two when the change is clear**, so that is what the detector does.

1. Time is cut into half-beat slices. Each note contributes in proportion to how long it sounds, and a fresh attack
   counts more than a note still ringing from earlier.
2. Notes are weighted by how reliable they are as harmony: a single note in a lead part counts for less than a
   stacked chord, very low notes count for less when judging the chord's *quality* (a walking bass passes through
   notes that are not in the chord), and sung melody counts for half.
3. A bar's slices are pooled, with downbeats counting most. Every chord of sixteen types (major, minor, power chord,
   7th, maj7, m7, sus2, sus4, add9, madd9, 6, m6, dim, m7♭5, dim7, aug) is scored on how much of the sound it explains
   and how much of the chord is actually played. Extensions (a 7th, 9th or 6th) must be clearly present, and the root
   must be played or be in the bass, otherwise the chord is ruled out.
4. Ties are broken by the **key** (the tonic, 4th and 5th are likelier roots, and so are chords made of the key's own
   notes), and by staying on the previous chord.
5. The bar is split in two only if both halves are clearly a chord of their own and two chords explain the bar
   noticeably better than one.
6. The **backing parts** are judged on their own. Where they play a clear chord that also fits everything played,
   it wins over the lead's licks. A **bass part** names the root only while it stays on one note; a bass that
   alternates between two notes has no single root to offer.

*Limits:* four notes can often be read two ways (A6 is F♯m7), and the detector will pick one; a tab with only a lead
part has nothing to cross-check against; chord changes are placed at the beat or half-bar, not to the exact note.

## Note roles and colours (`roles.ts`)

Every note gets two roles, using the same seven numbers and colours:

- **Role in the chord**: 1 root, 3 third, 5 fifth, 7 seventh, 2 ninth, 4 eleventh, 6 sixth or thirteenth.
  A note that is not in the chord is grey.
- **Degree in the key**: 1 to 7 in the scale of the key section the note falls in. A note outside the scale is grey.

On the tonic chord the two always agree; on every other chord they differ, which is the point. A small **♭ or ♯** before
a note says how it is altered against the major scale (a minor third is a ♭ on the 3rd, a dominant seventh a ♭ on the 7th,
a diminished seventh a ♭♭7); in a minor key the 3rd, 6th and 7th of the scale carry a ♭ in the same way.

The colours are the common scale-degree scheme used on fretboard charts, set in `roles.ts`.

## The note-name staff (`vite-plugin-tab-note-names.ts`)

An optional second tab staff directly under the tab, showing the note (D, F♯, B♭) where the tab shows the fret
number. Using note letters in place of fret numbers is an old teaching idea (the bass teacher Gary Willis called it
"Alpha Tab"); no notation software offers it, so this builds it. Names come from the string's tuning plus the fret
plus any capo, and are spelled with flats or sharps to suit the key signature. Harmonics show the note you hear.

alphaTab draws scores in a Web Worker and keeps its renderer classes internal, so there is no way to add a staff
from the page. The feature is therefore added by a small Vite plugin that **patches alphaTab at build time**. Every
patch is an exact text match: if alphaTab ever changes that text, the build fails with the name of the patch instead
of quietly losing the feature, and alphaTab is pinned to one version for that reason. The patches are
all in that one file (alphaTab is MPL-2.0; see [CREDITS](../CREDITS.md)).

## Chord shapes (`shapes.ts`)

- **Ordinary chart.** One shape per chord, *searched for* rather than looked up: every combination of strings, open
  strings and frets within one hand's reach is tried, and the cheapest wins (all the chord's notes, root lowest, no
  gaps, at most four fingers, open position if there is a good one, otherwise a barre). That is why every chord in
  every key and tuning has a shape, and why the familiar ones (C, G, D, Am, F, Bm…) come out as the familiar shapes.
- **Shell voicings.** Three notes on three adjacent strings: root position, first and second inversion. A triad gives
  root, 3rd, 5th. A chord with a 7th, 6th or 9th keeps the root, the 3rd and that note and drops the 5th. A power
  chord is root, 5th, octave. Each shape sits at its own lowest position, so an inversion landing lower on the neck than
  the root position is expected. The three shapes are shown lowest fret first by default (whichever is nearest the nut sits on the left),
  or in inversion order (root, 1st, 2nd). The strings default to D-G-B and shift to E-A-D, A-D-G or G-B-E.
- Charts assume standard tuning unless you switch to the song's tuning. The tab's own voicing is deliberately ignored:
  these are generic shapes for the chord.

## Concert pitch and shapes (`transpose.ts`)

A tab's strings already say how the guitar is tuned (an Eb tab lists Eb Bb Gb Db Ab Eb), so the analysis hears the real, sounding pitches: **concert pitch**. For a
guitar tuned down, a guitarist names things by the **shapes** they finger, as if in standard tuning, and that is what the tab's fret numbers are for. The two differ by a
fixed number of semitones: how far the strings are below standard, less any capo. It is found only when most strings agree on one shift (so drop D, DADGAD and Open G
count as no shift) and wraps by octaves. The shapes view moves every key and chord name up by that amount; scale degrees and numerals do not change. Colours always use the
sounding analysis, so nothing is corrected twice.

## Where the music rests (`recentre.ts`)

Pitch profiles cannot always tell the centre of a stretch of music: F♯ Dorian has exactly the notes of B major. After the first pass, a section's key is replaced by another
only if that key covers the notes clearly better (3 points of the note weight or more) and the chords rest on its tonic clearly more, or nearly as much when the section opens
on that chord. The other reading is kept as the runner-up, and the confidence is capped because it is a judgement between modes.

## The fretboard and CAGED (`FretboardWidget.vue`)

Every fretted position of a note in the key is drawn as a dot coloured by its scale degree. The notes sounding at the playback position are read straight from the
selected track (string and fret, with the capo added), so they are exactly what the tab shows.

The optional **CAGED** overlay uses the standard teaching system: the five open major chord shapes C, A, G, E and D each slide up the neck as a barre shape, and
together they tile the whole fretboard end to end in the order C-A-G-E-D, then C again an octave up. For a key, each shape is moved until its root is the key's tonic,
and the frets it spans are tinted. A minor key uses the shapes of its relative major (A minor sits in the C major shapes). The bands are the chord shapes' own spans, so
neighbouring bands share a boundary fret; they are a map of the neck, not a claim about which shape to play.

## Tests

```bash
cd frontend
deno test --no-check src/theory
```

(The repo's root `deno test` deliberately skips `frontend/`.) The tests cover spelling, key detection and
modulation, chord detection (including the lick, flourish and bass-versus-guitar cases), roles and alterations, and every
chord type in every key for both kinds of shape.

## Sources

- C. L. Krumhansl and E. J. Kessler, "Tracing the dynamic changes in perceived tonal organization in a spatial
  representation of musical keys", *Psychological Review* 89 (1982): the key profiles.
- Template-based chord recognition and Viterbi smoothing are standard techniques in music-information retrieval; this is a
  small, readable version of them, not a new method.
