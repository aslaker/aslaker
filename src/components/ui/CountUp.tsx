import { useInView } from "../../hooks/useInView";
import { useCountUp } from "../../hooks/useCountUp";

interface CountUpProps {
	value: number;
	suffix?: string;
	className?: string;
	style?: React.CSSProperties;
}

/** A number that counts up from zero the first time it scrolls into view. */
export function CountUp({ value, suffix = "", className, style }: CountUpProps) {
	const [ref, inView] = useInView<HTMLSpanElement>();
	const shown = useCountUp(value, inView);

	return (
		<span ref={ref} className={className} style={style}>
			<span aria-hidden="true">
				{shown}
				{suffix}
			</span>
			<span className="sr-only">
				{value}
				{suffix}
			</span>
		</span>
	);
}
