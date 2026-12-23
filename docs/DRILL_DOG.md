# Drill Dog

A mode for plain technique drilling: a library of standard exercises, each remembering the tempo you have reached, with a
button that picks one for you. The drills are ordinary tabs and play in the ordinary player. What is new is that **BPM is
the thing being managed**.

## The loop

1. **Drill Me Dog** picks a drill (see *Picking*) and opens it.
2. The drill starts at the BPM you reached last time (first time: the drill's own starting BPM).
3. A count-in, then the drill loops **N times** (default 4, set per drill). A small counter shows `Loop 2 of 4`.
4. After the last loop it stops and asks how it felt at that BPM:

   | Answer | BPM next time |
   | --- | --- |
   | **Drop back** (too hard) | −3 |
   | **Stay** (nearly there) | same |
   | **Progress** (comfortable) | +3 |

5. The answer and the BPM are saved. **Next drill** goes straight to another pick.

BPM can also be nudged by hand (±3) before playing; whatever you finish on is what is saved.

## Data

Drills are normal tabs with an extra `drill` block in `config.json`; nothing else about a tab changes.

```ts
drill: {
    slug: string          // stable id from the catalogue, so re-seeding never duplicates or resets a drill
    category: "picking" | "fretting" | "scales" | "chords" | "theory"
    summary: string       // one line: what it trains
    how: string           // how to play it (shown above the tab)
    startBpm: number      // where a new drill begins (usually 60)
    bpm: number           // where you are now
    loops: number         // loops per round
    plays: number
    lastPlayedAt?: string
    lastVerdict?: "drop" | "stay" | "progress"
    history: { at: string; bpm: number; verdict: ... }[]   // capped at the last 50
}
```

* **Drill files are authored at 100 BPM**, so the player's *Speed %* equals the BPM. Drill mode simply labels it BPM.
* Drills do not appear in the song library; they have their own section on the tabs page.
* The catalogue is code (`backend/drills/catalogue.ts`). Each drill is generated as alphaTex, converted to a Guitar Pro
  file with alphaTab, and created as a tab. The seeder is idempotent: it only adds drills whose slug is missing, and never
  touches `bpm`/`history`. Changing a drill's notes later is a `replace` of its file.

## API

* `GET  /api/drills`: all drills with their progress.
* `POST /api/drills/pick` `{ category?, excludeId? }`: the Dog's pick, `{ id }`.
* `POST /api/tab/:id/drill/result` `{ bpm, verdict }`: store the result and return the new BPM.
* `POST /api/drills/seed`: add any catalogue drills not yet present (also runs once when the server starts).

## Picking

Random, weighted so the Dog leans on what needs work, and never the drill just played:

`weight = 1 + 0.3 × days since last played (max 14) + 3 if never played + 2 if the last verdict was "drop"`

Optional category filter. Progress already made is not punished: a drill at a high BPM is just as likely as any other.

## Screens

* **Tabs page, Drill Dog section** (above the library, collapsible): the **Drill Me Dog** button, category chips as a
  filter, and the drills grouped by category: name, current BPM, a small trend arrow from the last two verdicts, and when
  it was last played.
* **Drill mode in the player** (a tab with a `drill` block): the standard UI, with
  * a drill bar under the title: category, what it trains, *how to play it*;
  * Speed shown as **BPM** with ±3 steppers;
  * looping on, metronome and count-in on by default, audio fixed to the synth;
  * the loop counter, and the **How did that feel?** check-in when the last loop ends.
  * Song-only things (sync, audio list, lyrics, parts) are hidden or inert.

## Catalogue (54 drills)

Standard exercises, no invention. Every drill is 2 to 15 bars, loops cleanly, standard tuning, a single clean guitar.

**Picking (8)**: chromatic 1-2-3-4; single-string bursts; string-crossing (down- and upstroke starts); skipped-string
crossing; accent shifting; subdivision ladder; palm-muted gallop; pedal-point picking.

**Fretting hand (12)**: chromatic 1-3-2-4, 1-4-2-3, 1-2-4-3, 1-3-4-2, 1-4-3-2; stretch chromatic; spider walk; 1-2/1-3/1-4
trills; legato chromatic; legato triplets; legato slides; whole-step bends.

**Scales (11)**: G major three notes per string, in triplets, in threes and in fours; A minor pentatonic box 1 to 5 each on
its own, and all five in a row; the pentatonic in threes; the A blues scale.

**Shell chords and changes (16)**: ii-V-I, I-vi-ii-V and a 12-bar blues in G as shells; five sets of open chord changes
(G-C-D-Em, A-D-E, Am-C-G-D, Em-C-G-D) and three one-minute pairs (G-C, D-A, Am-Dm); E-shape and A-shape barre chords;
power chord shifts; arpeggio picking; the D-DU-UDU strum; a 12-bar blues shuffle in A.

**Theory (7)**: diatonic thirds; triads by quality; natural notes on the 6th and 5th strings; octave shapes; intervals from
C; seventh-chord arpeggios; a major scale on one string.

Not built: economy-picking sweeps (they need odd-length bars), CAGED shell voice-leading.

## Where it lives

* `backend/drills/catalogue.ts`: the drills, as alphaTex generators.
* `backend/drills/drills.ts`: seeding, the weighted pick, recording a round. `drills_test.ts` covers the rules.
* `frontend/src/components/DrillDog.vue`: the section on the tabs page.
* `frontend/src/pages/Tab.vue`: drill mode (`drill` computed, `setupDrill`, `finishDrillRound`, the check-in dialog).
