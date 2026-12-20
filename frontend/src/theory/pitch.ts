/** Pitch-class names and key spelling. A pitch class is 0-11, with C = 0. */

export type Mode = "major" | "minor";

const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLAT_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];

// Keys written with flats. F♯/G♭ is spelled with sharps; C and A minor have no accidentals.
const FLAT_MAJOR_TONICS = new Set([5, 10, 3, 8, 1]); // F B♭ E♭ A♭ D♭
const FLAT_MINOR_TONICS = new Set([0, 2, 3, 5, 7, 10]); // Cm Dm E♭m Fm Gm B♭m

export function mod12(n: number): number {
    return ((Math.round(n) % 12) + 12) % 12;
}

export function keyUsesFlats(tonic: number, mode: Mode): boolean {
    return (mode === "major" ? FLAT_MAJOR_TONICS : FLAT_MINOR_TONICS).has(mod12(tonic));
}

export function pcName(pc: number, flats: boolean): string {
    return (flats ? FLAT_NAMES : SHARP_NAMES)[mod12(pc)];
}

export function keyName(tonic: number, mode: Mode): string {
    return `${pcName(tonic, keyUsesFlats(tonic, mode))} ${mode}`;
}

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const NATURAL_PC = [0, 2, 4, 5, 7, 9, 11];
const SCALE_STEPS: Record<Mode, number[]> = {
    major: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10], // natural minor
};

/** Pitch classes of the key's scale, tonic first. */
export function scalePitchClasses(tonic: number, mode: Mode): number[] {
    return SCALE_STEPS[mode].map((step) => mod12(tonic + step));
}

/**
 * The scale's seven note names, tonic first, one letter each (A♭ B♭ C D♭ ...,
 * never G♯ next to A♭), which is how a musician would write the scale.
 */
export function spellScale(tonic: number, mode: Mode): string[] {
    const tonicName = pcName(tonic, keyUsesFlats(tonic, mode));
    const startLetter = LETTERS.indexOf(tonicName[0]);
    return scalePitchClasses(tonic, mode).map((pc, degree) => {
        const letterIndex = (startLetter + degree) % 7;
        // Distance from the natural letter, taken the short way round (-6..+5)
        let diff = mod12(pc - NATURAL_PC[letterIndex]);
        if (diff > 6) {
            diff -= 12;
        }
        const accidental = diff === 0 ? "" : diff > 0 ? "♯".repeat(diff) : "♭".repeat(-diff);
        return LETTERS[letterIndex] + accidental;
    });
}
