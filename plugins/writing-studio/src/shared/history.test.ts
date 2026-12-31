import { describe, expect, it } from "vitest";

import { authorText, filesDiff, filterRows, markYourEdits, proseDiff, rawDiff, wordDiff, type HistoryRow, type Part } from "./history.ts";

type Kind = HistoryRow["by"]["kind"];
const rowsOf = (...oldestFirst: Kind[]) =>
	markYourEdits(
		oldestFirst
			.map((kind, i) => ({ sha: String(i), at: "", by: { kind, author: kind === "agent" ? "duet" : "Jane" }, step: null, subject: "", pushed: true }))
			.reverse(),
	);
const marked = (rows: HistoryRow[]) => rows.filter((r) => r.yourEdit).map((r) => Number(r.sha)).sort();

describe("rows", () => {
	it("marks a human commit right after an agent's, and nothing else (REQ-56, OKR-3)", () => {
		expect(marked(rowsOf("agent", "human", "human", "agent", "human"))).toEqual([1, 4]);
		expect(marked(rowsOf("agent", "outside", "human", "human"))).toEqual([]);
		expect(marked(rowsOf("human"))).toEqual([]);
	});

	it("filters after marking: Human has the ones made outside too (REQ-60)", () => {
		const rows = rowsOf("agent", "human", "outside");
		expect(filterRows(rows, "All")).toHaveLength(3);
		expect(filterRows(rows, "Agent").map((r) => r.sha)).toEqual(["0"]);
		expect(filterRows(rows, "Human").map((r) => [r.sha, r.yourEdit])).toEqual([["2", false], ["1", true]]);
		expect(rows.map((r) => authorText(r.by))).toEqual(["Outside studio · Jane", "You", "Duet"]);
	});
});

const marks = (parts: Part[]) => parts.map(({ op, text }) => (op === "same" ? text : op === "del" ? `[-${text}-]` : `{+${text}+}`)).join("");
const blocks = (a: string, b: string) => proseDiff(a, b).map((x) => ("unchanged" in x ? x.unchanged : marks(x.parts)));

describe("the prose diff (REQ-57)", () => {
	it("marks the changed words and folds what didn't change", () => {
		expect(marks(wordDiff("It always works", "It often works"))).toBe("It [-always-]{+often+} works");
		// Not word by word: "[-Nobody-]{+On+} [-ever-]{+the+}" can't be read.
		expect(marks(wordDiff("A line. Nobody ever cuts one.", "A line. On the teams I know, few do."))).toBe("A line. [-Nobody ever cuts one-]{+On the teams I know, few do+}.");
		expect(blocks("One.\n\nTwo.\n\nIt always works.\n\nFour.", "One.\n\nTwo.\n\nIt often works.\n\nFour.")).toEqual([2, "It [-always-]{+often+} works.", 1]);
	});

	it("pairs a rewritten paragraph with its own old text, not with a new one above it", () => {
		expect(blocks("Agents leave comments in the code.", "A new start.\n\nAgents leave many comments in the code.")).toEqual(["{+A new start.+}", "Agents leave {+many +}comments in the code."]);
		expect(blocks("Gone for good.\n\nKeep this line here.", "Keep that line here.")).toEqual(["[-Gone for good.-]", "Keep [-this-]{+that+} line here."]);
	});

	it("sees no change in line endings and blank lines", () => {
		expect(blocks("One.\r\n\r\nTwo.\r\n", "One.\n\n\nTwo.")).toEqual([2]);
	});
});

const post = (front: string, body = "Text.\n") => `---\n${front}\n---\n\n${body}`;

describe("a diff of files", () => {
	it("shows front matter as field rows (REQ-57.1)", () => {
		const [diff, ...rest] = filesDiff({ "post.md": post("title: T\nstage: ready\ntags: [a]\ngone: x"), "notes.md": "N" }, { "post.md": post("title: T\nstage: draft\ntags: [a, b]\npoint:"), "notes.md": "N" });
		expect(rest).toEqual([]);
		expect(diff).toEqual({
			name: "post.md",
			front: { rows: [{ field: "stage", from: "ready", to: "draft" }, { field: "tags", from: "[a]", to: "[a, b]" }, { field: "gone", from: "x", to: "none" }] },
			prose: [],
			note: "",
		});
	});

	it("shows a first commit as all new", () => {
		expect(filesDiff({}, { "post.md": post("stage: seed") })).toEqual([
			{ name: "post.md", only: "added", front: { rows: [{ field: "stage", from: "none", to: "seed" }] }, prose: [{ parts: [{ op: "ins", text: "Text." }] }], note: "" },
		]);
	});

	it("gives front matter that doesn't parse as raw lines", () => {
		const [diff] = filesDiff({ "post.md": post("stage: draft") }, { "post.md": post("stage: draft\ntitle: 'open") });
		expect(diff!.front).toEqual({ lines: [{ op: "same", text: "---" }, { op: "same", text: "stage: draft" }, { op: "ins", text: "title: 'open" }, { op: "same", text: "---" }] });
	});

	it.each([
		[post("title: T"), post('title: "T"'), "Only formatting changed in the front matter. Markdown shows it."],
		["One.\n\nTwo.\n", "One.\n\n\nTwo.\n", "Only formatting changed in the text. Markdown shows it."],
		[post("title: T"), post("title: U"), ""],
		[post("title: T"), post("title: T").replace("---\n\nText", "---\nText"), "Only formatting changed in the text. Markdown shows it."],
	])("says so when only formatting changed: %j → %j", (a, b, note) => {
		expect(filesDiff({ "post.md": a }, { "post.md": b })[0]!.note).toBe(note);
	});

	it("gives the raw lines with some around them (REQ-57.2)", () => {
		expect(rawDiff("post.md", "a\nb\nc\n", "a\nB\nc")).toEqual([
			[
				{ op: "same", text: "a" },
				{ op: "del", text: "b" },
				{ op: "del", text: "c" },
				{ op: "ins", text: "B" },
				{ op: "ins", text: "c" },
				{ op: "same", text: "No newline at end of file", note: true },
			],
		]);
		expect(rawDiff("post.md", "a\r\n", "a\n")[0]).toEqual([{ op: "del", text: "a␍" }, { op: "ins", text: "a" }]);
		expect(rawDiff("post.md", "a\r\nb\r\n", "a\r\nc\r\n")[0]!.map((l) => l.text)).toEqual(["a", "b", "c"]);
	});
});
