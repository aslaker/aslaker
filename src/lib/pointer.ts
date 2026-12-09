import type { PointerEvent } from "react";

/**
 * Writes the pointer's position inside the element to the --mx and --my custom
 * properties, for the CSS spotlights (.spotlight-card, .hero-spotlight). It sets
 * styles directly so moving the pointer doesn't re-render React.
 */
export function trackPointer(event: PointerEvent<HTMLElement>): void {
	const el = event.currentTarget;
	const rect = el.getBoundingClientRect();
	el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
	el.style.setProperty("--my", `${event.clientY - rect.top}px`);
}
