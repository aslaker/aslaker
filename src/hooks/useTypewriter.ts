import { useEffect, useState } from "react";
import { prefersReducedMotion } from "../lib/motion";

/**
 * Types `text` out one character every `speed` ms once `active` turns true,
 * after `delay` ms. Returns how many characters are showing.
 */
export function useTypewriter(
	text: string,
	active: boolean,
	{ speed = 40, delay = 0 }: { speed?: number; delay?: number } = {},
): number {
	const [count, setCount] = useState(0);

	useEffect(() => {
		if (!active) return;
		if (prefersReducedMotion()) {
			setCount(text.length);
			return;
		}
		let interval: ReturnType<typeof setInterval> | undefined;
		const timeout = setTimeout(() => {
			const start = performance.now();
			interval = setInterval(() => {
				const n = Math.min(
					text.length,
					Math.floor((performance.now() - start) / speed) + 1,
				);
				setCount(n);
				if (n >= text.length) clearInterval(interval);
			}, speed);
		}, delay);
		return () => {
			clearTimeout(timeout);
			clearInterval(interval);
		};
	}, [active, text, speed, delay]);

	return count;
}
