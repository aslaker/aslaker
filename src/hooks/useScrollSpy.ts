import { useEffect, useState } from "react";

/**
 * Returns the id of the section the reader is in: the last of `ids` (in page
 * order) whose top has scrolled above `line` (a fraction of the viewport
 * height). Returns null above the first section.
 */
export function useScrollSpy(ids: string[], line = 0.4): string | null {
	const [active, setActive] = useState<string | null>(null);
	const key = ids.join("|");

	useEffect(() => {
		const sectionIds = key ? key.split("|") : [];
		if (sectionIds.length === 0) return;

		let frame = 0;
		const update = () => {
			frame = 0;
			const y = window.innerHeight * line;
			let current: string | null = null;
			for (const id of sectionIds) {
				const el = document.getElementById(id);
				if (el && el.getBoundingClientRect().top <= y) current = id;
			}
			setActive((prev) => (prev === current ? prev : current));
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(update);
		};

		update();
		window.addEventListener("scroll", schedule, { passive: true });
		window.addEventListener("resize", schedule);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", schedule);
			window.removeEventListener("resize", schedule);
		};
	}, [key, line]);

	return active;
}
