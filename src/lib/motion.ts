/**
 * Timing helpers shared by the site's animations. The frame functions are pure
 * (time in, state out) so components can drive them from one clock and tests
 * can check them without timers.
 */

export function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
	);
}

export function easeOutCubic(t: number): number {
	const clamped = Math.min(1, Math.max(0, t));
	return 1 - Math.pow(1 - clamped, 3);
}

/** How many characters a typewriter starting at `start` has typed after `elapsed` ms. */
export function typedLength(
	length: number,
	elapsed: number,
	start: number,
	step: number,
): number {
	return Math.max(0, Math.min(length, Math.floor((elapsed - start) / step)));
}

const GLYPHS = "01<>/#$%&*+=?";

export interface DecodedChar {
	char: string;
	state: "hidden" | "scrambling" | "locked";
}

export interface DecodeTiming {
	/** When the first character locks in. */
	start: number;
	/** Gap between characters locking in. */
	step: number;
	/** Gap between characters starting to scramble. */
	lead?: number;
}

/**
 * One frame of the decode effect: each character shows cycling glyphs, then
 * locks to its real value, left to right. At elapsed 0 every character is
 * hidden, so server-rendered markup matches the first client render.
 */
export function decodeFrame(
	text: string,
	elapsed: number,
	{ start, step, lead = 20 }: DecodeTiming,
): DecodedChar[] {
	return Array.from(text).map((char, i) => {
		if (elapsed >= start + i * step) return { char, state: "locked" };
		if (elapsed > 0 && elapsed >= i * lead) {
			const glyph =
				char === " "
					? " "
					: GLYPHS[(Math.floor(elapsed / 45) + i * 5) % GLYPHS.length];
			return { char: glyph, state: "scrambling" };
		}
		return { char, state: "hidden" };
	});
}

export function decodeDuration(text: string, { start, step }: DecodeTiming): number {
	return start + Array.from(text).length * step;
}

/** True when every character of `query` appears in `label`, in order. */
export function fuzzyMatch(label: string, query: string): boolean {
	const q = query.trim().toLowerCase();
	const l = label.toLowerCase();
	let i = 0;
	for (const ch of l) {
		if (ch === q[i]) i++;
		if (i === q.length) return true;
	}
	return q.length === 0;
}
