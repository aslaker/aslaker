// @vitest-environment node
import { describe, expect, it } from "vitest";

import { GARDEN } from "../server/test-fixtures.ts";
import type { TurnLine } from "../server/types.ts";
import {
	cleanField,
	localDate,
	parseFrontMatter,
	setFrontMatterField,
	shapeGardenFile,
	shapingNotes,
	splitProposal,
} from "./garden.ts";

const TODAY = "2026-12-16";
const at = "2026-12-16T10:00:00.000Z";
const SEED = GARDEN["two-way-doors-in-practice.md"]!;
const card = (title = "", point = "", audience = "") => ({ title, point, audience });
const FULL = card(
	"Who gets hurt if this merges?",
	"Decide what an agent may merge by who gets hurt, not by size.",
	"Engineering leads",
);

/** The lines of `after` that differ from `before`, which must have as many lines. */
function changedLines(before: string, after: string) {
	const a = before.split("\n");
	const b = after.split("\n");
	expect(b).toHaveLength(a.length);
	return b.filter((l, i) => l !== a[i]);
}

describe("parseFrontMatter", () => {
	it("returns the fields and the body", () => {
		expect(parseFrontMatter("---\nstage: seed\ntitle:\n---\n\nBody\n")).toEqual({
			data: { stage: "seed", title: null },
			body: "\nBody\n",
		});
	});

	it("throws when the block is missing or isn't a set of fields", () => {
		expect(() => parseFrontMatter("No block")).toThrow(/No front matter/);
		expect(() => parseFrontMatter("---\n- a\n- b\n---\n")).toThrow(/isn't a set of fields/);
		expect(() => parseFrontMatter("---\n---\n")).toThrow(/isn't a set of fields/);
	});
});

describe("setFrontMatterField", () => {
	it("replaces the post line and leaves every other byte alone", () => {
		const text = GARDEN["teaching-an-agent-my-voice.md"]!;
		const next = setFrontMatterField(text, "post", "teaching-an-agent-my-voice");
		expect(next).toBe(text.replace("\npost:\n", "\npost: teaching-an-agent-my-voice\n"));
	});

	it("replaces indented lines under the field, and keeps the line endings", () => {
		const text = "---\r\nstage: ready\r\npost:\r\n  - old\r\n  - older\r\ntitle: T\r\n---\r\n\r\nBody\r\n";
		expect(setFrontMatterField(text, "post", "new-slug")).toBe(
			"---\r\nstage: ready\r\npost: new-slug\r\ntitle: T\r\n---\r\n\r\nBody\r\n",
		);
	});

	it("adds the field before the closing --- when it's missing", () => {
		expect(setFrontMatterField("---\nstage: seed\n---\nBody", "post", "a-b")).toBe("---\nstage: seed\npost: a-b\n---\nBody");
		expect(setFrontMatterField("---\n---\n", "post", "a")).toBe("---\npost: a\n---\n");
	});

	it("doesn't take a field that only starts the same, or a nested one", () => {
		expect(setFrontMatterField("---\nposter: x\nmeta:\n  post: y\n---\n", "post", "z")).toBe(
			"---\nposter: x\nmeta:\n  post: y\npost: z\n---\n",
		);
	});

	it("quotes a slug YAML would read as another type", () => {
		for (const slug of ["007", "null", "1e3", "true", "0x1f"]) {
			const next = setFrontMatterField("---\npost:\n---\n", "post", slug);
			expect(next, slug).toBe(`---\npost: "${slug}"\n---\n`);
			expect(parseFrontMatter(next).data.post, slug).toBe(slug);
		}
		// Plain when YAML reads it back as the same string.
		for (const slug of ["a-b", "2026-12-16"]) {
			const next = setFrontMatterField("---\npost:\n---\n", "post", slug);
			expect(next, slug).toBe(`---\npost: ${slug}\n---\n`);
			expect(parseFrontMatter(next).data.post, slug).toBe(slug);
		}
	});

	it("quotes a value YAML would misread, and throws without front matter", () => {
		expect(setFrontMatterField("---\npost:\n---\n", "post", "a: b")).toBe('---\npost: "a: b"\n---\n');
		expect(() => setFrontMatterField("No block", "post", "x")).toThrow(/No front matter/);
		expect(() => setFrontMatterField("---\nstage: seed\n", "post", "x")).toThrow(/no closing/);
	});

	it("writes prose plain and on one line, however long, and reads it back", () => {
		const long = `Good architects, not good architecture, ${"and then some ".repeat(20).trim()}`;
		for (const value of ["Good architects, not good architecture", "It's for engineering leads", long]) {
			const next = setFrontMatterField("---\ntitle:\n---\n", "title", value);
			expect(next, value).toBe(`---\ntitle: ${value}\n---\n`);
			expect(parseFrontMatter(next).data.title).toBe(value);
		}
		for (const value of ["Agents: a field guide #1", "- not a list", "[draft]", "x #y"]) {
			const next = setFrontMatterField("---\ntitle:\n---\n", "title", value);
			expect(next.split("\n"), value).toHaveLength(4);
			expect(parseFrontMatter(next).data.title, value).toBe(value);
		}
	});

	it("replaces a block scalar with a blank line inside it whole, and keeps blank lines before the next key", () => {
		const text = "---\nstage: seed\npoint: |\n  First.\n\n  Second.\naudience:\n---\n\nBody\n";
		const next = setFrontMatterField(text, "point", "New point");
		expect(next).toBe("---\nstage: seed\npoint: New point\naudience:\n---\n\nBody\n");
		expect(parseFrontMatter(next).data.point).toBe("New point");

		const spaced = "---\npoint: |\n  First.\n\n  Second.\n\naudience:\n---\n";
		expect(setFrontMatterField(spaced, "point", "New point")).toBe("---\npoint: New point\n\naudience:\n---\n");
		expect(setFrontMatterField("---\npoint: x\n\n---\n", "point", "y")).toBe("---\npoint: y\n\n---\n");
	});

	it("writes a bare key for an empty value", () => {
		expect(setFrontMatterField("---\npoint: Old\n---\n", "point", "")).toBe("---\npoint:\n---\n");
		expect(setFrontMatterField("---\nstage: seed\n---\n", "point", "")).toBe("---\nstage: seed\npoint:\n---\n");
	});
});

describe("cleanField and localDate", () => {
	it("trims and collapses whitespace, newlines included", () => {
		expect(cleanField("  Who   gets\n\nhurt?\t ")).toBe("Who gets hurt?");
		expect(cleanField(" \n ")).toBe("");
	});

	it("gives a local YYYY-MM-DD date", () => {
		expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
		expect(localDate()).toMatch(/^\d{4}-\d\d-\d\d$/);
	});
});

describe("splitProposal", () => {
	it("takes the Skeptic's block off the reply and keeps only its own fields (REQ-14)", () => {
		const text = 'Who is this for?\n\n<proposal>{"point":"P","audience":"A","title":"T"}</proposal>';
		expect(splitProposal("skeptic", text)).toEqual({
			reply: "Who is this for?",
			proposal: { point: "P", audience: "A" },
		});
		expect(splitProposal("clio", 'Try this.\n<proposal>{"title": " Who  gets\\nhurt? ", "point": "X"}</proposal>\n\n')).toEqual({
			reply: "Try this.",
			proposal: { title: "Who gets hurt?" },
		});
	});

	it("reads a ```json fence inside the block, and takes the last block", () => {
		const fenced = 'Here.\n<proposal>\n```json\n{"title": "Fenced"}\n```\n</proposal>';
		expect(splitProposal("clio", fenced)).toEqual({ reply: "Here.", proposal: { title: "Fenced" } });
		const two = 'A <proposal>{"title":"Old"}</proposal>\nB\n<proposal>{"title":"New"}</proposal>';
		expect(splitProposal("clio", two)).toEqual({
			reply: 'A <proposal>{"title":"Old"}</proposal>\nB',
			proposal: { title: "New" },
		});
	});

	it("keeps the whole text and gives no proposal when the JSON doesn't parse (REQ-14)", () => {
		for (const text of [
			'Hmm.\n<proposal>{"title": "Unclosed</proposal>',
			"Hmm.\n<proposal>title: Not JSON</proposal>",
			"Hmm.\n<proposal>[1, 2]</proposal>",
		]) {
			expect(splitProposal("clio", text), text).toEqual({ reply: text });
		}
	});

	it("drops the block but gives no proposal without an own, non-empty text field (REQ-14)", () => {
		expect(splitProposal("clio", 'Nothing yet.\n<proposal>{"point":"Not mine"}</proposal>')).toEqual({ reply: "Nothing yet." });
		expect(splitProposal("skeptic", 'Hm.\n<proposal>{"point":"  ","audience":3}</proposal>')).toEqual({ reply: "Hm." });
		expect(splitProposal("skeptic", 'Hm.\n<proposal>{"point":"P","audience":null}</proposal>')).toEqual({
			reply: "Hm.",
			proposal: { point: "P" },
		});
		expect(splitProposal("drafter", '# Post\n<proposal>{"title":"T"}</proposal>')).toEqual({ reply: "# Post" });
	});

	it("leaves a reply with no block, or a block that isn't last, as it is (REQ-14)", () => {
		expect(splitProposal("clio", "Just talk.")).toEqual({ reply: "Just talk." });
		const middle = 'Before <proposal>{"title":"T"}</proposal> and after.';
		expect(splitProposal("clio", middle)).toEqual({ reply: middle });
	});

	it("hides an unclosed trailing block while the reply streams", () => {
		expect(splitProposal("clio", "Three options.\n\n<proposal")).toEqual({ reply: "Three options." });
		expect(splitProposal("skeptic", 'Ok.\n<proposal>{"point": "Half')).toEqual({ reply: "Ok." });
	});
});

describe("shapingNotes", () => {
	const turns: TurnLine[] = [
		{ role: "user", text: "Help me shape this idea.", at, target: "all", shaping: true },
		{ role: "agent", agentId: "clio", text: "Title?", at, shaping: true, proposal: { title: "Hers" } },
		{ role: "agent", agentId: "skeptic", text: "Who?", at, shaping: true, proposal: { point: "P", audience: "A" } },
		{ role: "user", text: `It's   for\nleads. ${"x".repeat(200)}`, at, target: "skeptic", shaping: true },
		{ role: "agent", agentId: "skeptic", text: "Half", at, shaping: true, stopped: true },
		{ role: "agent", agentId: "skeptic", text: "No block", at, shaping: true },
		{ role: "agent", agentId: "skeptic", text: "Point only", at, shaping: true, proposal: { point: "Sharper" } },
		{ role: "user", text: "Write the first draft.", at, target: "all" },
		{ role: "agent", agentId: "clio", text: "Drafting comment", at },
	];

	it("notes Adam's messages and each finished proposal, from `through` on, skipping drafting lines (REQ-19)", () => {
		const notes = shapingNotes(turns, 0);
		expect(notes).toHaveLength(5);
		expect(notes.slice(0, 3)).toEqual([
			"You: Help me shape this idea.",
			'Clio proposed the title "Hers".',
			'The Skeptic proposed the point "P" and the audience "A".',
		]);
		expect(notes[3]).toMatch(/^You: It's for leads\. x+…$/);
		expect(notes[3]).toHaveLength("You: ".length + 160);
		expect(notes[4]).toBe('The Skeptic proposed the point "Sharper".');

		expect(shapingNotes(turns, 3)).toEqual([notes[3], notes[4]]);
		expect(shapingNotes(turns, turns.length)).toEqual([]);
	});

	it("lists a round's proposals Clio first, whichever parallel reply was saved first", () => {
		const skepticFirst: TurnLine[] = [turns[0]!, turns[2]!, turns[1]!, turns[3]!, turns[6]!];
		expect(shapingNotes(skepticFirst, 0)).toEqual(shapingNotes(turns, 0));
	});
});

describe("shapeGardenFile", () => {
	const today = { notes: [], today: TODAY };

	it("writes the three fields, ready and today, and keeps the body byte for byte (REQ-17)", () => {
		const out = shapeGardenFile(SEED, FULL, today);
		expect(out.complete).toBe(true);
		expect(out.stage).toBe("ready");
		expect(out.appended).toBe("");
		expect(changedLines(SEED, out.text).sort()).toEqual(
			[
				"stage: ready",
				`tended: ${TODAY}`,
				"title: Who gets hurt if this merges?",
				"point: Decide what an agent may merge by who gets hurt, not by size.",
				"audience: Engineering leads",
			].sort(),
		);
		// The body, after the front matter, is the same bytes.
		expect(out.text.slice(out.front.length)).toBe(parseFrontMatter(SEED).body);
		expect(SEED.endsWith(parseFrontMatter(SEED).body)).toBe(true);
		expect(out.front).toBe(out.text.slice(0, out.text.indexOf("\n---\n") + 5));
		expect(parseFrontMatter(out.text).data).toMatchObject({ ...FULL, stage: "ready", tended: TODAY, planted: "2026-12-10" });
	});

	it("changes only those five lines in a file with other keys, an empty post and notes (REQ-17)", () => {
		const text =
			"---\nstage: growing\nplanted: 2026-12-01 # first\ntended: 2026-12-02\ntitle: Old title\npoint:\naudience:\npost:\ntags: [agents, merging]\nextra:\n  nested: keep\n---\n\n## Seed\n\nOne line.\n\n## Notes\n\n- A note, with  two spaces.\n";
		const out = shapeGardenFile(text, FULL, today);
		expect(changedLines(text, out.text).sort()).toEqual(
			[
				"stage: ready",
				`tended: ${TODAY}`,
				"title: Who gets hurt if this merges?",
				"point: Decide what an agent may merge by who gets hurt, not by size.",
				"audience: Engineering leads",
			].sort(),
		);
		expect(out.text).toContain("\npost:\ntags: [agents, merging]\nextra:\n  nested: keep\n---\n");
		expect(out.text).toContain("planted: 2026-12-01 # first\n");
	});

	it("rewrites a line only when its value changes, and never sets post", () => {
		const text = `---\nstage: ready\ntended: ${TODAY}\ntitle:   Same title  \npoint: P\naudience: A\npost:\n---\n\nBody\n`;
		const out = shapeGardenFile(text, card("Same title", "P", "A"), today);
		expect(out.text).toBe(text);
		expect(out.stage).toBe("ready");
	});

	it("saves progress without moving the stage when a field is empty (REQ-18)", () => {
		const out = shapeGardenFile(SEED, card("Who gets hurt?", "  ", "Engineering leads"), today);
		expect(out.complete).toBe(false);
		expect(out.stage).toBe("seed");
		expect(changedLines(SEED, out.text).sort()).toEqual(
			["audience: Engineering leads", `tended: ${TODAY}`, "title: Who gets hurt?"].sort(),
		);
		expect(out.text).toContain("\npoint:\n");
		expect(out.text).toContain("\nstage: seed\n");
	});

	it("moves growing to ready, keeps ready when a field is cleared, and never touches published", () => {
		const growing = GARDEN["teaching-an-agent-my-voice.md"]!;
		expect(shapeGardenFile(growing, FULL, today).stage).toBe("ready");

		const ready = GARDEN["good-architects.md"]!;
		const cleared = shapeGardenFile(ready, card("Good architects, not good architecture", "", "Senior engineers"), today);
		expect(cleared.stage).toBe("ready");
		expect(cleared.text).toContain("\npoint:\n");
		expect(cleared.text).toContain("\nstage: ready\n");

		const published = GARDEN["why-emdash.md"]!;
		const out = shapeGardenFile(published, FULL, today);
		expect(out.stage).toBe("published");
		expect(out.text).toContain("\nstage: published\n");
		expect(out.text).toContain("\npost: why-i-moved-the-blog-to-emdash\n");
	});

	it("quotes a value YAML would misread and cleans whitespace first", () => {
		const out = shapeGardenFile(SEED, card("Agents: a field guide #1", "  It's\n a  claim. ", "007"), today);
		expect(out.text).toContain('\ntitle: "Agents: a field guide #1"\n');
		expect(out.text).toContain("\npoint: It's a claim.\n");
		expect(out.text).toContain('\naudience: "007"\n');
		expect(parseFrontMatter(out.text).data).toMatchObject({
			title: "Agents: a field guide #1",
			point: "It's a claim.",
			audience: "007",
		});
	});

	it("appends dated shaping notes, adding the missing last newline first (REQ-19)", () => {
		const notes = ["You: Help me.", 'Clio proposed the title "T".'];
		const out = shapeGardenFile(SEED, FULL, { notes, today: TODAY });
		expect(out.appended).toBe(`\n## Shaping notes (${TODAY})\n\n- You: Help me.\n- Clio proposed the title "T".\n`);
		expect(out.text.endsWith(out.appended)).toBe(true);
		expect(out.text.slice(0, -out.appended.length)).toBe(shapeGardenFile(SEED, FULL, today).text);

		const bare = "---\nstage: seed\ntitle:\npoint:\naudience:\n---\n\n## Seed\n\nNo newline at the end";
		const tail = shapeGardenFile(bare, FULL, { notes, today: TODAY });
		expect(tail.appended.startsWith("\n\n## Shaping notes")).toBe(true);
		expect(tail.text).toContain("No newline at the end\n\n## Shaping notes");
	});

	it("keeps CRLF line endings, in the front matter and the notes", () => {
		const crlf = SEED.replace(/\n/g, "\r\n");
		const out = shapeGardenFile(crlf, FULL, { notes: ["You: Hi."], today: TODAY });
		expect(out.text.replace(/\r\n/g, "")).not.toContain("\n");
		expect(out.text).toContain("\r\nstage: ready\r\n");
		expect(out.text).toContain(`\r\ntended: ${TODAY}\r\n`);
		expect(out.appended).toBe(`\r\n## Shaping notes (${TODAY})\r\n\r\n- You: Hi.\r\n`);
		expect(parseFrontMatter(out.text).body.startsWith(parseFrontMatter(crlf).body)).toBe(true);
	});

	it("throws for front matter that doesn't read or a stage that isn't one", () => {
		expect(() => shapeGardenFile("No block", FULL, today)).toThrow(/No front matter/);
		expect(() => shapeGardenFile("---\nstage: sprouting\n---\n", FULL, today)).toThrow(/stage has to be/);
		expect(() => shapeGardenFile("---\nstage: seed\ntitle: [a]\n---\n", FULL, today)).toThrow(/title has to be plain text/);
	});
});
