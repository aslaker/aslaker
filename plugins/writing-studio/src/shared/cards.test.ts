import { describe, expect, it } from "vitest";

import { anchorOf, isStale, locate, replaceAt, splitReplacement, streamedReason, suggestsChange, type Anchor, type Card } from "./cards.ts";

const BODY = "The first paragraph opens the post.\n\nAgents leave comments too. Nobody reads them.\n\nThe last paragraph closes it.\n";
const anchorIn = (body: string, text: string, nth = 0): Anchor => {
	let from = body.indexOf(text);
	for (let i = 0; i < nth; i++) from = body.indexOf(text, from + 1);
	return anchorOf(body, from, from + text.length)!;
};

describe("anchorOf", () => {
	it("leaves the blanks at the ends out, and is null for only blanks", () => {
		const from = BODY.indexOf("Agents") - 2;
		expect(anchorOf(BODY, from, from + 29)).toEqual({
			from: from + 2,
			text: "Agents leave comments too.",
			before: BODY.slice(from + 2 - 32, from + 2),
			after: BODY.slice(from + 28, from + 60),
		});
		expect(anchorOf(BODY, from, from + 2)).toBeNull();
		expect(anchorOf(BODY, 3, 3)).toBeNull();
	});
});

describe("locate (REQ-45)", () => {
	it("follows the passage when text elsewhere changes", () => {
		const anchor = anchorIn(BODY, "Agents leave comments too.");
		expect(locate(BODY, anchor)).toBe(anchor.from);
		expect(locate(`New.\n\n${BODY}`, anchor)).toBe(anchor.from + 6);
		expect(locate(BODY.replace("opens the post", "opens it"), anchor)).toBe(anchor.from - 6);
		expect(locate(BODY.replace("Nobody reads them", "x"), anchor)).toBe(anchor.from);
		// Both neighbors are new, and the words are too many to be a coincidence.
		expect(locate("A. Agents leave comments too. B.", anchor)).toBe(3);
	});

	it("is null once the passage changed, and finds it again when that's undone", () => {
		const anchor = anchorIn(BODY, "Agents leave comments too.");
		expect(locate(BODY.replace("comments too", "comments"), anchor)).toBeNull();
		expect(locate(BODY, anchor)).toBe(anchor.from);
	});

	it("never takes the same words elsewhere for the passage", () => {
		const short = "Yes.\n\nSomething in between that is long enough to tell.\n\nYes.";
		expect(locate(short.slice(4), anchorIn(short, "Yes."))).toBeNull();
		expect(locate(short, anchorIn(short, "Yes.", 1))).toBe(short.length - 4);

		const line = "The same long sentence, word for word.";
		const twice = `Here is the start of the post, long enough.\n\n${line}\n\nA middle with enough words to be a neighbor.\n\n${line}\n\nAnd here is the end of it, long enough too.`;
		const first = anchorIn(twice, line);
		expect(first.repeated).toEqual({ nth: 0, of: 1 });
		expect(locate(twice, first)).toBe(first.from);
		expect(locate(twice.replace(line, "Rewritten."), first)).toBeNull();
	});

	it("tells copies with the same neighbors apart by their order, and is null when one of them is gone", () => {
		const line = "- Yes, it does\n";
		const list = line.repeat(9);
		const fourth = anchorIn(list, "Yes, it does", 3);
		expect(locate(list, fourth)).toBe(fourth.from);
		// As long as one line: the third is now where the fourth was.
		expect(locate(`- A new line.\n\n${list}`, fourth)).toBe(fourth.from + line.length);
		expect(locate(`${line.repeat(3)}- No\n${line.repeat(5)}`, fourth)).toBeNull();
	});

	it("works at the edges of the body, with a CRLF inside, and for all of it", () => {
		const crlf = "One\r\ntwo\r\n\r\nThree\r\n";
		const anchor = anchorIn(crlf, "One\r\ntwo");
		expect(replaceAt(crlf, locate(crlf, anchor)!, anchor, "1")).toBe("1\r\n\r\nThree\r\n");
		expect(locate("Short", anchorIn("Short", "Short"))).toBe(0);
		expect(locate("Not Short at all", anchorIn("Short", "Short"))).toBeNull();
	});
});

describe("a reply", () => {
	it("gives the reason and the replacement, in the file's line endings", () => {
		const reply = "It claims too much.\n\n<replacement>\n\nMost agents do.\n\nNot all.  \n\n</replacement>\n";
		expect(splitReplacement(reply)).toEqual({ reason: "It claims too much.", replacement: "Most agents do.\n\nNot all." });
		expect(splitReplacement(reply, "\r\n").replacement).toBe("Most agents do.\r\n\r\nNot all.");
		expect(splitReplacement("Cut it.\n<replacement></replacement>")).toEqual({ reason: "Cut it.", replacement: "" });
	});

	it.each(["Just talk.", "Why.\n<replacement>A</replacement>\n<replacement>B</replacement>", "Why.\n<replacement>A", "Why.</replacement>A<replacement>"])(
		"has no replacement without exactly one block: %j",
		(text) => expect(splitReplacement(text).replacement).toBeUndefined(),
	);

	it("never shows the block while it streams, not even half of its tag", () => {
		const reply = "Is 2 < 3?\n<replacement>\nNew\n</replacement>";
		for (let n = 0; n <= reply.length; n++) expect("Is 2 < 3?".startsWith(streamedReason(reply.slice(0, n)))).toBe(true);
		expect(streamedReason("Is 2 < 3")).toBe("Is 2 < 3");
	});
});

describe("a card", () => {
	const card = (extra: Partial<Card> = {}): Card => ({ id: "1", agent: "skeptic", at: "", anchor: anchorIn(BODY, "Nobody reads them."), outcome: "done", reason: "", replacement: "Few do.", ...extra });

	it("suggests nothing when it repeats the passage, whatever the line endings", () => {
		expect(suggestsChange(card())).toBe(true);
		expect(suggestsChange(card({ replacement: "Nobody reads them." }))).toBe(false);
		expect(suggestsChange(card({ anchor: { ...card().anchor, text: "a\r\nb" }, replacement: "a\nb" }))).toBe(false);
		expect(suggestsChange(card({ outcome: "error" }))).toBe(false);
	});

	it("is stale once its text is in a commit, even when the passage is still in it", () => {
		expect(isStale(card(), BODY)).toBe(false);
		expect(isStale(card({ applied: true }), BODY)).toBe(true);
	});
});
