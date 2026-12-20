/**
 * alphaTab stave profiles with a note-name tab staff under the tab staff are
 * the normal profile id plus this offset (Tab -> Tab + note names, and so on).
 * The profiles are registered by vite-plugin-tab-note-names.ts, which patches
 * alphaTab at build time. Keep this number in sync with nothing else: the
 * plugin imports it from here.
 */
export const NOTE_NAMES_PROFILE_OFFSET = 100;
