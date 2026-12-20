import type { Analysis, ChordRegion } from "./analyze.ts";
import { chordName } from "./chords.ts";
import type { KeySegment } from "./key.ts";
import { keyUsesFlats, mod12 } from "./pitch.ts";

/**
 * Two ways to name the same music on a guitar that is not in standard tuning:
 *
 *  - concert pitch: the notes and key you actually hear (a guitar tuned down a semitone playing a G minor
 *    shape sounds F♯ minor);
 *  - shapes: the names a guitarist uses, as if the guitar were in standard tuning (that same music is "G minor").
 *
 * The analysis is always done on the sounding notes. This turns its names into the shapes view by moving every
 * key and chord up by `shift` semitones. Scale degrees and roman numerals do not change.
 */

const STANDARD: Record<number, number[]> = {
    6: [40, 45, 50, 55, 59, 64], // E A D G B E
    4: [28, 33, 38, 43], // bass E A D G
};

/**
 * How many semitones the names move up to get from concert pitch to the shapes: how far the instrument is tuned down,
 * less the capo. Zero for standard tuning, for open or alternate tunings that are not one clean shift (DADGAD), and
 * for instruments with no strings. Drop tunings count: drop D is standard apart from one string, so it is 0.
 *
 * @param tuning open strings as MIDI notes, lowest string first
 */
export function tuningShift(tuning: number[] | null | undefined, capo = 0): number {
    const standard = tuning ? STANDARD[tuning.length] : undefined;
    if (!tuning || !standard) {
        return 0;
    }
    const counts = new Map<number, number>();
    for (let i = 0; i < tuning.length; i++) {
        const down = standard[i] - tuning[i];
        counts.set(down, (counts.get(down) ?? 0) + 1);
    }
    // Most strings must agree, so one dropped string does not matter but an open tuning is left alone
    const [down, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const clean = count >= tuning.length - 2 ? down : 0;
    // An octave changes no name, so keep the shift to the nearest semitone offset (-6..+5)
    return mod12(clean - capo + 6) - 6;
}

function shiftSegment(seg: KeySegment, shift: number): KeySegment {
    return {
        ...seg,
        tonic: mod12(seg.tonic + shift),
        runnerUp: { tonic: mod12(seg.runnerUp.tonic + shift), mode: seg.runnerUp.mode },
        likely: seg.likely.map((k) => ({ ...k, tonic: mod12(k.tonic + shift) })),
    };
}

/** The analysis with every key and chord named as the shapes. Returns the same object for a shift of 0. */
export function shiftAnalysis(analysis: Analysis, shift: number): Analysis {
    if (shift === 0) {
        return analysis;
    }
    const segments = analysis.key.segments.map((seg) => shiftSegment(seg, shift));
    const overallIndex = analysis.key.overall ? analysis.key.segments.indexOf(analysis.key.overall) : -1;
    const overall = analysis.key.overall ? (overallIndex >= 0 ? segments[overallIndex] : shiftSegment(analysis.key.overall, shift)) : null;

    const chords: ChordRegion[] = analysis.chords.map((region) => {
        if (!region.chord) {
            return region;
        }
        const chord = {
            root: mod12(region.chord.root + shift),
            suffix: region.chord.suffix,
            slashBass: region.chord.slashBass >= 0 ? mod12(region.chord.slashBass + shift) : -1,
        };
        const seg = segments[region.keySegment];
        return { ...region, chord, name: chordName(chord, seg ? keyUsesFlats(seg.tonic, seg.mode) : false) };
    });

    return {
        ...analysis,
        key: { ...analysis.key, segments, overall },
        chords,
        declaredKey: analysis.declaredKey ? { tonic: mod12(analysis.declaredKey.tonic + shift), mode: analysis.declaredKey.mode } : null,
    };
}
