import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "../lib/motion";

interface InViewOptions {
	threshold?: number;
	rootMargin?: string;
}

/**
 * Becomes true the first time the element scrolls into view, then stays true.
 * It is true straight away under reduced motion or without IntersectionObserver,
 * so content never stays hidden.
 */
export function useInView<T extends Element = HTMLDivElement>({
	threshold = 0,
	rootMargin = "0px 0px -12% 0px",
}: InViewOptions = {}) {
	const ref = useRef<T>(null);
	const [inView, setInView] = useState(false);

	useEffect(() => {
		const el = ref.current;
		if (!el || inView) return;
		if (typeof IntersectionObserver === "undefined" || prefersReducedMotion()) {
			setInView(true);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setInView(true);
					observer.disconnect();
				}
			},
			{ threshold, rootMargin },
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, [inView, threshold, rootMargin]);

	return [ref, inView] as const;
}
