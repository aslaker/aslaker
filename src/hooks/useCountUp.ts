import { useEffect, useState } from "react";
import { easeOutCubic, prefersReducedMotion } from "../lib/motion";

/**
 * Counts from 0 up to `target` (easeOutCubic) once `active` turns true. It starts
 * at `target` so server-rendered markup shows the real number.
 */
export function useCountUp(target: number, active: boolean, duration = 1300): number {
	const [value, setValue] = useState(target);

	useEffect(() => {
		if (prefersReducedMotion()) {
			setValue(target);
			return;
		}
		if (!active) {
			setValue(0);
			return;
		}
		const start = performance.now();
		let frame = requestAnimationFrame(function tick(now) {
			const progress = (now - start) / duration;
			setValue(Math.round(target * easeOutCubic(progress)));
			if (progress < 1) frame = requestAnimationFrame(tick);
		});
		return () => cancelAnimationFrame(frame);
	}, [target, active, duration]);

	return value;
}
