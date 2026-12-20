import type { Plugin } from "vite";
import { NOTE_NAMES_PROFILE_OFFSET, NOTE_NAMES_VARIANTS } from "./src/note-names.ts";

/**
 * Adds an optional "note names" tab staff to alphaTab: a copy of the tab staff
 * directly under it that shows the note (D, F#, Bb...) where the tab shows the
 * fret number. alphaTab has no hook for this, and its renderer classes are
 * internal, so we patch its source at build time.
 *
 * It has to be a build-time patch because alphaTab renders in a Web Worker: a
 * tweak made from the page would never reach the code that draws the score.
 * Register this plugin for both the page build and the worker build.
 *
 * Every patch is an exact text match. If a future alphaTab changes any of that
 * text the build fails with the name of the patch, rather than quietly losing
 * the feature. alphaTab is pinned to one version in package.json for that reason.
 */

interface Patch {
    name: string;
    find: string;
    replace: string;
}

// Pitch-class names. Flats are used when the bar's key signature is flat.
// ♯ is the sharp sign and ♭ the flat sign.
const NOTE_NAME_HELPERS = `
const TAB_NOTE_NAMES_SHARP = ["C", "C\\u266f", "D", "D\\u266f", "E", "F", "F\\u266f", "G", "G\\u266f", "A", "A\\u266f", "B"];
const TAB_NOTE_NAMES_FLAT = ["C", "D\\u266d", "D", "E\\u266d", "E", "F", "G\\u266d", "G", "A\\u266d", "A", "B\\u266d", "B"];

// How the names are shifted and spelled, read from the stave profile id (see src/note-names.ts). Set before each note is laid out.
let noteNameStyle = { custom: false, shift: 0, flats: false };

function noteNameStyleFor(profileId) {
	const code = Math.floor(profileId / ${NOTE_NAMES_PROFILE_OFFSET}) - 2;
	if (code < 0) return { custom: false, shift: 0, flats: false };
	return { custom: true, shift: (code >> 1) - 12, flats: (code & 1) === 1 };
}

function tabNoteName(pitch, note) {
	const flats = noteNameStyle.custom ? noteNameStyle.flats : note.beat.voice.bar.keySignature < 0;
	const names = flats ? TAB_NOTE_NAMES_FLAT : TAB_NOTE_NAMES_SHARP;
	return names[((Math.round(pitch) + noteNameStyle.shift) % 12 + 12) % 12];
}

/**
 * Turn the text the tab staff would print for a note ("5", "(5)", "<12>", "x")
 * into the same text with the note name in place of the number.
 * Harmonics show the note you hear, not the fret you touch.
 */
function tabNoteNameText(text, note) {
	if (text.startsWith("<")) return "<" + tabNoteName(note.realValue, note) + ">";
	return text.replace(/\\d+(?:\\.\\d+)?/, (num) => tabNoteName(note.stringTuning + Number.parseFloat(num), note));
}

// A note can carry a flat/sharp mark (a minor 3rd, a flat 7th, ...). The page has no way to hand the drawing
// code anything but colours, so it passes the mark in the ALPHA of an otherwise unused colour slot:
// 0 none, 1 flat, 2 sharp, 3 double flat. The tab staff reads NumberedAccidentals, the note-name staff
// NumberedEffects (no tab staff draws either).
const TAB_MARKS = [null, "\\u266d", "\\u266f", "\\u266d\\u266d"];

function tabMarkCode(note, onNameStaff) {
	const color = note.style?.colors?.get(onNameStaff ? NoteSubElement.NumberedEffects : NoteSubElement.NumberedAccidentals);
	return color ? color.a : 0;
}

class NoteNameTabBarRenderer extends TabBarRenderer {
	static StaffId = "tab-notes";
	// Read by NoteNumberGlyph.doLayout
	showNoteNames = true;
	// The staff above already shows the rhythm
	get rhythmMode() {
		return TabRhythmMode.Hidden;
	}
}

class NoteNameTabBarRendererFactory extends TabBarRendererFactory {
	constructor() {
		// No effect bands: bends, vibrato, palm mute... are already on the tab staff above
		super([]);
	}
	get staffId() {
		return NoteNameTabBarRenderer.StaffId;
	}
	create(renderer, bar) {
		return new NoteNameTabBarRenderer(renderer, bar);
	}
}

`;

const patches: Patch[] = [
    {
        // The staff type itself, defined once TabBarRenderer and its factory exist
        name: "note-name staff classes",
        find: "//#region src/Environment.ts",
        replace: NOTE_NAME_HELPERS + "//#region src/Environment.ts",
    },
    {
        // Put the new staff right after the tab staff: staves are laid out in this list's order
        name: "register note-name staff",
        find: "\tstatic _createDefaultStaveProfiles() {",
        replace: `\tstatic _registerNoteNameStaff = (() => {
		const renderers = Environment.defaultRenderers;
		const tabIndex = renderers.findIndex((f) => f.staffId === TabBarRenderer.StaffId);
		renderers.splice(tabIndex + 1, 0, new NoteNameTabBarRendererFactory());
	})();
	static _createDefaultStaveProfiles() {`,
    },
    {
        // For every profile that has a tab staff, add profile + OFFSET that also has the note-name staff
        name: "note-name stave profiles",
        find: "\t\tstaveProfiles.set(StaveProfile.TabMixed, new Set([TabBarRenderer.StaffId]));\n\t\treturn staveProfiles;",
        replace: `\t\tstaveProfiles.set(StaveProfile.TabMixed, new Set([TabBarRenderer.StaffId]));
		for (const [profile, staves] of [...staveProfiles]) {
			if (staves.has(TabBarRenderer.StaffId)) {
				// One profile per shift and spelling, all drawing the same staves
				for (let variant = 0; variant < ${NOTE_NAMES_VARIANTS}; variant++) {
					staveProfiles.set(profile + ${NOTE_NAMES_PROFILE_OFFSET} * (1 + variant), new Set([...staves, NoteNameTabBarRenderer.StaffId]));
				}
			}
		}
		return staveProfiles;`,
    },
    {
        // Let the normal layout run, then swap the numbers for names and re-measure
        name: "note names in tab numbers",
        find: "\tdoLayout() {\n\t\tconst n = this._note;\n\t\tlet fret = n.fret - n.beat.voice.bar.staff.transpositionPitch;",
        replace: `\tdoLayout() {
		this._doLayoutFrets();
		if (this.renderer.showNoteNames && !this.isEmpty) {
			noteNameStyle = noteNameStyleFor(this.renderer.scoreRenderer.settings.display.staveProfile);
			this._noteString = tabNoteNameText(this._noteString, this._note);
			if (this._trillNoteString) this._trillNoteString = tabNoteNameText(this._trillNoteString, this._note);
			const canvas = this.renderer.scoreRenderer.canvas;
			canvas.font = this.renderer.resources.tablatureFont;
			const hasTrill = !!this._trillNoteString;
			this.noteStringWidth = canvas.measureText(this._noteString + (hasTrill ? " " : "")).width;
			this.width = this.noteStringWidth;
			if (hasTrill) {
				canvas.font = this.renderer.resources.graceFont;
				this._trillNoteStringWidth = 3 + canvas.measureText(this._trillNoteString).width;
				this.width += this._trillNoteStringWidth;
			}
		}
		this._markText = null;
		this._markWidth = 0;
		if (!this.isEmpty) {
			const code = tabMarkCode(this._note, !!this.renderer.showNoteNames);
			if (code > 0 && code < TAB_MARKS.length) {
				const canvas = this.renderer.scoreRenderer.canvas;
				canvas.font = this.renderer.resources.graceFont;
				this._markText = TAB_MARKS[code];
				this._markWidth = canvas.measureText(this._markText).width + 1;
				this.width += this._markWidth;
			}
		}
	}
	_doLayoutFrets() {
		const n = this._note;
		let fret = n.fret - n.beat.voice.bar.staff.transpositionPitch;`,
    },
    {
        // Colour: the note-name staff reads its colour from a different slot than the tab staff, so the two
        // can show different schemes (the slot is NoteSubElement.NumberedNumber: no tab staff uses it)
        name: "note-name colour slot (text)",
        find: "\t\tthis.paintTrill(x, y, canvas);\n\t\tconst _ = ElementStyleHelper.note(canvas, NoteSubElement.GuitarTabFretNumber, this._note);",
        replace: "\t\tthis.paintTrill(x, y, canvas);\n\t\tconst _ = ElementStyleHelper.note(canvas, this.renderer.showNoteNames ? NoteSubElement.NumberedNumber : NoteSubElement.GuitarTabFretNumber, this._note);",
    },
    {
        name: "note-name colour slot (trill text)",
        find: "\tpaintTrill(x, cy, canvas) {\n\t\tconst _ = ElementStyleHelper.note(canvas, NoteSubElement.GuitarTabFretNumber, this._note);",
        replace: "\tpaintTrill(x, cy, canvas) {\n\t\tconst _ = ElementStyleHelper.note(canvas, this.renderer.showNoteNames ? NoteSubElement.NumberedNumber : NoteSubElement.GuitarTabFretNumber, this._note);",
    },
    {
        // Draw the flat/sharp mark just before the number, small and in the same colour
        name: "flat/sharp mark on tab numbers",
        find: "\tpaint(cx, cy, canvas) {\n\t\tif (this.isEmpty) return;\n\t\tconst textWidth = this.noteStringWidth + this._trillNoteStringWidth;",
        replace: `\tpaint(cx, cy, canvas) {
\t\tthis._paintFret(cx, cy, canvas);
\t\tif (!this._markText || this.isEmpty) return;
\t\tconst textWidth = this.noteStringWidth + this._trillNoteStringWidth;
\t\tconst textX = cx + this.x + (this.width - textWidth) / 2;
\t\tconst _ = ElementStyleHelper.note(canvas, this.renderer.showNoteNames ? NoteSubElement.NumberedNumber : NoteSubElement.GuitarTabFretNumber, this._note);
\t\ttry {
\t\t\tconst prevFont = canvas.font;
\t\t\tcanvas.font = this.renderer.resources.graceFont;
\t\t\tcanvas.fillText(this._markText, textX - this._markWidth, cy + this.y - this.height * 0.3);
\t\t\tcanvas.font = prevFont;
\t\t} finally {
\t\t\t_?.[Symbol.dispose]?.();
\t\t}
\t}
\t_paintFret(cx, cy, canvas) {
\t\tif (this.isEmpty) return;
\t\tconst textWidth = this.noteStringWidth + this._trillNoteStringWidth;`,
    },
    {
        // Chord names above the staff must not share a row with section labels ("[Intro] Intro"): alphaTab only
        // checks that their beats differ, not how wide the text is, so a long label ran over the chord names.
        name: "chord names get their own row",
        find: "\tget canShareBand() {\n\t\treturn true;\n\t}\n\tget sizingMode() {\n\t\treturn EffectBarGlyphSizing.SingleOnBeat;\n\t}\n\tshouldCreateGlyph(_settings, beat) {\n\t\treturn beat.hasChord;",
        replace: "\tget canShareBand() {\n\t\treturn false;\n\t}\n\tget sizingMode() {\n\t\treturn EffectBarGlyphSizing.SingleOnBeat;\n\t}\n\tshouldCreateGlyph(_settings, beat) {\n\t\treturn beat.hasChord;",
    },
];

export function tabNoteNames(): Plugin {
    return {
        name: "tab-note-names",
        enforce: "pre",
        transform(code, id) {
            // Only the full, unminified alphaTab core: the patches match its exact text
            if (!/alphatab[\\/]dist[\\/]alphaTab\.core\.mjs$/i.test(id.split("?")[0])) {
                return null;
            }
            let patched = code;
            for (const patch of patches) {
                const count = patched.split(patch.find).length - 1;
                if (count !== 1) {
                    throw new Error(
                        `tab-note-names: patch "${patch.name}" matched ${count} times in ${id} (expected 1). ` +
                            "alphaTab has probably changed: update vite-plugin-tab-note-names.ts.",
                    );
                }
                patched = patched.replace(patch.find, () => patch.replace);
            }
            return { code: patched, map: null };
        },
    };
}
