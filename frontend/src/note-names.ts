/**
 * alphaTab stave profiles with a note-name tab staff under the tab staff are
 * the normal profile id plus a multiple of this offset (Tab -> Tab + note names, and so on).
 * The profiles are registered by vite-plugin-tab-note-names.ts, which patches
 * alphaTab at build time. Keep this number in sync with nothing else: the
 * plugin imports it from here.
 */
export const NOTE_NAMES_PROFILE_OFFSET = 100;

/**
 * The note names can be shifted up or down some semitones (a guitar tuned down is named as if it were in standard
 * tuning), in sharps or flats. The only thing that reaches the drawing code in alphaTab's render worker is the profile
 * id, so the shift is part of it: base + OFFSET * (1 + code), where code 0 is "no shift, spell by the file's key
 * signature" and the others are one per shift (-12..+12) and spelling.
 */
export const NOTE_NAMES_VARIANTS = 1 + 25 * 2;

export function noteNamesProfile(base: number, shift = 0, flats = false): number {
    if (!shift) {
        return base + NOTE_NAMES_PROFILE_OFFSET;
    }
    const clamped = Math.max(-12, Math.min(12, Math.round(shift)));
    return base + NOTE_NAMES_PROFILE_OFFSET * (2 + (clamped + 12) * 2 + (flats ? 1 : 0));
}
