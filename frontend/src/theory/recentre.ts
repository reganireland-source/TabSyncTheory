import type { KeyAnalysis, KeySegment } from "./key.ts";
import { type ChordSymbol, isDiatonic } from "./chords.ts";
import { mod12, type Mode, scalePitchClasses } from "./pitch.ts";

/**
 * Pitch-class profiles cannot always tell which note a stretch of music is centred on. F♯ Dorian (F♯ G♯ A B C♯ D♯ E)
 * has exactly the notes of B major, and a riff on F♯ and A that visits B is much more "F♯ minor" than "B major" to anyone
 * playing it, but the profile sees a B major scale. Chords and bass settle it, because music rests on its tonic.
 *
 * A key replaces the detected one only when it clearly fits the notes better AND the harmony sits on it clearly more,
 * so stretches the profile already reads well are left alone.
 */

/** Share of the notes' weight that lies inside the key's scale */
export function coverage(hist: number[], tonic: number, mode: Mode): number {
    const total = hist.reduce((a, b) => a + b, 0);
    if (total === 0) {
        return 0;
    }
    const inside = scalePitchClasses(tonic, mode).reduce((sum, pc) => sum + hist[pc], 0);
    return inside / total;
}

/** The new key must cover the notes at least this much better (a share of the total) */
const MIN_COVERAGE_GAIN = 0.03;
/** ...and the chords must sit on its tonic at least this much more than on the detected tonic... */
const CLEAR_ROOT_RATIO = 1.25;
/** ...or, when the section opens on its tonic chord, nearly as much (a vamp from the tonic to the chord above it) */
const OPENING_ROOT_RATIO = 0.8;
/** ...and on at least this share of the time, so it is a real centre and not a passing chord */
const MIN_ROOT_SHARE = 0.25;

/** Scales the "home" score of a key into a probability; a judgement call, so kept soft */
const HOME_SCALE = 0.3;

function recentreSegment(seg: KeySegment, hist: number[], roots: number[], openingRoot: number): KeySegment {
    const slices = roots.reduce((a, b) => a + b, 0);
    if (slices === 0) {
        return seg;
    }
    const share = (tonic: number) => roots[tonic] / slices;
    const own = { cover: coverage(hist, seg.tonic, seg.mode), root: share(seg.tonic) };

    let best: { tonic: number; mode: Mode; root: number; cover: number } | null = null;
    for (const mode of ["major", "minor"] as Mode[]) {
        for (let tonic = 0; tonic < 12; tonic++) {
            if (tonic === seg.tonic && mode === seg.mode) {
                continue;
            }
            const cover = coverage(hist, tonic, mode);
            const root = share(tonic);
            const ratio = tonic === openingRoot ? OPENING_ROOT_RATIO : CLEAR_ROOT_RATIO;
            if (cover >= own.cover + MIN_COVERAGE_GAIN && root >= MIN_ROOT_SHARE && root >= own.root * ratio && (!best || root > best.root)) {
                best = { tonic, mode, root, cover };
            }
        }
    }
    if (!best) {
        return seg;
    }
    // Between the two readings of the same notes, how much each is "home": the notes' fit and the chords' rest on it
    const homeScore = (cover: number, root: number) => cover + root;
    const newWeight = Math.exp(homeScore(best.cover, best.root) / HOME_SCALE);
    const oldWeight = Math.exp(homeScore(own.cover, own.root) / HOME_SCALE);
    const pNew = newWeight / (newWeight + oldWeight);
    return {
        ...seg,
        tonic: best.tonic,
        mode: best.mode,
        // The old key becomes the runner-up: it is the other way to hear the same notes
        runnerUp: { tonic: seg.tonic, mode: seg.mode },
        likely: [
            { tonic: best.tonic, mode: best.mode, p: pNew },
            { tonic: seg.tonic, mode: seg.mode, p: 1 - pNew },
        ],
        // A judgement between modes, so not as sure as a plain profile match
        confidence: Math.min(seg.confidence, 0.6),
    };
}

/** A call between relative keys with less certainty than this is settled by the home key */
const UNSURE_SECTION = 0.85;
/** A section folds into the song's home key when the home key covers its notes almost as well as its own key does */
const FOLD_TOLERANCE = 0.06;
type HomeKey = { tonic: number; mode: Mode; score: number; rival: { tonic: number; mode: Mode }; p: number };
/** Scales a score difference into a probability: a lead of this much is about 73 to 27 */
const HOME_SOFTNESS = 0.35;
/** Neighbouring keys differ by a single note, so how well a scale covers the notes is the sharpest evidence there is */
const HOME_COVERAGE_WEIGHT = 3;
/** How much the chords resting on a key's tonic count against how well its scale covers the notes, choosing the home key */
const HOME_ROOT_WEIGHT = 0.6;
/** Opening and ending on the tonic chord: a small push towards it */
const HOME_ENDS_WEIGHT = 0.08;
/** A section folds into the home key only if its chords spend at least this share of the time on the home tonic */
const MIN_HOME_REST = 0.2;
/** Share of a section's chords that must be the home key's own notes for it to count as the home key */
const ALL_HOME_CHORDS = 0.95;
/** A section the notes called with this much certainty is not second-guessed by the chords alone */
const SURE_FOR_CHORDS = 0.9;
/** A section the profile called with certainty still folds into the home key when the home key covers its notes this much better and all its chords are the home key's own */
const COVERAGE_OVERRIDE = 0.05;
/** How much the share of chords made only of a key's own notes counts, choosing the home key */
const HOME_DIATONIC_WEIGHT = 0.5;
/** A section folds into the home key, whatever its chords rest on, when the home key holds this much more of its chords */
const DIATONIC_GAIN = 0.15;

/** Share of the chords (one per slice) whose every note is in the key's scale */
function diatonicShare(chords: ChordSymbol[], tonic: number, mode: Mode): number {
    return chords.length === 0 ? 0 : chords.filter((c) => isDiatonic(c, tonic, mode)).length / chords.length;
}

/** Relative keys whose scores are closer than this are a tie */
const HOME_TIE = 0.12;

/**
 * The key the whole song is at home in. Neighbouring keys (C♯ minor, G♯ minor, E major, B major) share nearly all
 * their notes, so the notes alone wander between them from section to section; where the harmony keeps coming back to
 * is the answer. Scale coverage, the chords' rest on the tonic, and the first and last chord vote.
 */
function homeKey(hist: number[], roots: number[], chords: ChordSymbol[], opening: number, closing: number, opener: { tonic: number; mode: Mode } | null): HomeKey {
    const slices = roots.reduce((a, b) => a + b, 0);
    let best = { tonic: 0, mode: "major" as Mode, score: -Infinity };
    const scores = new Map<string, number>();
    for (const mode of ["major", "minor"] as Mode[]) {
        for (let tonic = 0; tonic < 12; tonic++) {
            const rest = slices > 0 ? roots[tonic] / slices : 0;
            const score = HOME_COVERAGE_WEIGHT * coverage(hist, tonic, mode) + HOME_ROOT_WEIGHT * rest + HOME_DIATONIC_WEIGHT * diatonicShare(chords, tonic, mode) + HOME_ENDS_WEIGHT * ((opening === tonic ? 1 : 0) + (closing === tonic ? 1 : 0));
            scores.set(`${tonic}${mode}`, score);
            if (score > best.score) {
                best = { tonic, mode, score };
            }
        }
    }
    let chosen: { tonic: number; mode: Mode; score: number } = best;
    // Relative major and minor share every note, and a song that alternates between their chords rests on both. When the
    // harmony cannot tell them apart, the key the opening section was heard in decides.
    if (opener) {
        const relative = best.mode === "major" ? { tonic: mod12(best.tonic + 9), mode: "minor" as Mode } : { tonic: mod12(best.tonic + 3), mode: "major" as Mode };
        const other = scores.get(`${relative.tonic}${relative.mode}`) ?? -Infinity;
        if (opener.tonic === relative.tonic && opener.mode === relative.mode && best.score - other < HOME_TIE) {
            chosen = { ...relative, score: other };
        }
    }
    // How sure: the lead over the best key that is a different scale (its relative is the same notes, not a rival)
    const sameNotes = (a: { tonic: number; mode: Mode }, b: { tonic: number; mode: Mode }) =>
        (a.tonic === b.tonic && a.mode === b.mode) || (a.mode !== b.mode && (a.mode === "major" ? mod12(a.tonic + 9) === b.tonic : mod12(a.tonic + 3) === b.tonic));
    let rival = { tonic: 0, mode: "major" as Mode, score: -Infinity };
    for (const [id, score] of scores) {
        const tonic = parseInt(id);
        const mode = id.endsWith("major") ? "major" : "minor";
        if (!sameNotes({ tonic, mode }, chosen) && score > rival.score) {
            rival = { tonic, mode, score };
        }
    }
    const lead = Math.exp(chosen.score / HOME_SOFTNESS);
    return { ...chosen, rival: { tonic: rival.tonic, mode: rival.mode }, p: lead / (lead + Math.exp(rival.score / HOME_SOFTNESS)) };
}

/** Scales that differ in at most one note: the same key, relative keys, and neighbours a fifth apart */
function nearScale(a: { tonic: number; mode: Mode }, b: { tonic: number; mode: Mode }): boolean {
    const notes = new Set(scalePitchClasses(a.tonic, a.mode));
    return scalePitchClasses(b.tonic, b.mode).filter((pc) => !notes.has(pc)).length <= 1;
}

/**
 * @param barHists one pitch-class histogram per bar
 * @param sliceRoots the chord root (0-11) of every half-beat slice in song order, or -1 for none
 * @param barFirstSlice index of each bar's first slice
 * @param barSliceCount number of slices in each bar
 */
export function recentreKey(key: KeyAnalysis, barHists: number[][], sliceRoots: number[], barFirstSlice: number[], barSliceCount: number[], sliceChords: (ChordSymbol | null)[] = []): KeyAnalysis {
    const sumBars = (from: number, to: number) => {
        const hist = new Array(12).fill(0);
        const roots = new Array(12).fill(0);
        let opening = -1; // the first chord in the stretch
        let closing = -1; // the last
        const chords: ChordSymbol[] = [];
        for (let bar = from; bar <= to && bar < barHists.length; bar++) {
            for (let pc = 0; pc < 12; pc++) {
                hist[pc] += barHists[bar][pc];
            }
            for (let i = 0; i < barSliceCount[bar]; i++) {
                const root = sliceRoots[barFirstSlice[bar] + i];
                const chord = sliceChords[barFirstSlice[bar] + i];
                if (chord) {
                    chords.push(chord);
                }
                if (root >= 0) {
                    roots[mod12(root)]++;
                    closing = mod12(root);
                    if (opening < 0) {
                        opening = mod12(root);
                    }
                }
            }
        }
        return { hist, roots, chords, opening, closing };
    };

    let changed = false;
    const whole = sumBars(0, barHists.length - 1);
    const home = homeKey(whole.hist, whole.roots, whole.chords, whole.opening, whole.closing, key.segments[0] ? { tonic: key.segments[0].tonic, mode: key.segments[0].mode } : null);

    // A section the home key explains about as well as its own key is the home key, not a modulation
    const settle = (seg: KeySegment): KeySegment => {
        const { hist, roots, chords, opening } = sumBars(seg.startBar, seg.endBar);
        const recentred = recentreSegment(seg, hist, roots, opening);
        if (recentred.tonic === home.tonic && recentred.mode === home.mode) {
            return recentred;
        }
        // Relative major and minor are the same notes, so an unsure call between them is not a modulation at all
        const relativeOfHome = recentred.mode !== home.mode &&
            (home.mode === "major" ? mod12(home.tonic + 9) === recentred.tonic : mod12(home.tonic + 3) === recentred.tonic);
        const unsure = (seg.likely[0]?.p ?? 0) < UNSURE_SECTION;
        // A real modulation has its own tonic chord to rest on. Where the chords rest on the home key's tonic at least as
        // much as on this section's own, it is the home key heard through a neighbour's scale.
        const slices = roots.reduce((a, b) => a + b, 0);
        const restsOnHome = slices > 0 && roots[home.tonic] / slices >= MIN_HOME_REST && roots[home.tonic] > roots[recentred.tonic];
        const chordsPreferHome = (seg.likely[0]?.p ?? 0) < SURE_FOR_CHORDS && diatonicShare(chords, home.tonic, home.mode) >= diatonicShare(chords, recentred.tonic, recentred.mode) + DIATONIC_GAIN;
        // Chords that are all the home key's own notes make a section the home key, whichever chord it leans on: a section
        // built on its iv or vi is still in the same scale, which is what "key" means here
        const chordsAllHome = (seg.likely[0]?.p ?? 0) < SURE_FOR_CHORDS && chords.length > 0 && diatonicShare(chords, home.tonic, home.mode) >= ALL_HOME_CHORDS;
        // The profile leans on the note a section dwells on, so a vamp on the home key's V (F, Bb, Eb over F: F mixolydian) reads
        // as that key. But when the home scale holds clearly more of the notes and every chord is its own, it is the home key.
        const scaleSaysHome = diatonicShare(chords, home.tonic, home.mode) >= ALL_HOME_CHORDS &&
            coverage(hist, home.tonic, home.mode) >= coverage(hist, recentred.tonic, recentred.mode) + COVERAGE_OVERRIDE;
        if (!restsOnHome && !chordsPreferHome && !chordsAllHome && !scaleSaysHome && !(relativeOfHome && unsure)) {
            return recentred;
        }
        if (nearScale(home, recentred) && coverage(hist, home.tonic, home.mode) >= coverage(hist, recentred.tonic, recentred.mode) - FOLD_TOLERANCE) {
            return {
                ...recentred,
                tonic: home.tonic,
                mode: home.mode,
                runnerUp: { tonic: home.rival.tonic, mode: home.rival.mode },
                // How far the whole song's evidence puts this key ahead of the best different scale
                likely: [
                    { tonic: home.tonic, mode: home.mode, p: home.p },
                    { tonic: home.rival.tonic, mode: home.rival.mode, p: 1 - home.p },
                ],
                confidence: Math.min(recentred.confidence, 0.6),
            };
        }
        return recentred;
    };
    const segments = key.segments.map((seg) => {
        const next = settle(seg);
        changed ||= next !== seg;
        return next;
    });
    let overall = key.overall;
    if (overall) {
        const next = settle(overall);
        changed ||= next !== overall;
        overall = next;
    }
    if (!changed) {
        return key;
    }
    // Two neighbouring sections that are now the same key are one section
    const merged: KeySegment[] = [];
    for (const seg of segments) {
        const last = merged[merged.length - 1];
        if (last && last.tonic === seg.tonic && last.mode === seg.mode) {
            merged[merged.length - 1] = { ...last, endBar: seg.endBar, confidence: Math.min(last.confidence, seg.confidence), crossChecked: last.crossChecked || seg.crossChecked };
        } else {
            merged.push(seg);
        }
    }
    return { ...key, segments: merged, overall };
}
