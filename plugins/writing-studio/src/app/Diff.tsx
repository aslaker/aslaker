// Changed words, told apart without color too: <del> is struck through and
// <ins> is underlined (REQ-87).
import type { Part } from "../shared/history.ts";

const TAGS = { same: "span", del: "del", ins: "ins" } as const;

export const Words = ({ parts }: { parts: readonly Part[] }) => (
	<>
		{parts.map(({ op, text }, i) => {
			const Tag = TAGS[op];
			return <Tag key={i}>{text}</Tag>;
		})}
	</>
);
