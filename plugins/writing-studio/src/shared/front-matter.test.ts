// @vitest-environment node
import { describe, expect, it } from "vitest";

import { cleanField, deleteFrontMatterField, parseFrontMatter, setFrontMatterField, setFrontMatterList, takeProposal } from "./front-matter.ts";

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
		const text = "---\nstage: growing\ntitle: Teaching an agent my voice\npoint:\npost:\n---\n\n## Seed\n\npost: not this one\n";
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

/** Every way a list can be written, each with `tags` as the field under test. */
const LISTS = {
	flow: "tags: [ai, agents]\n",
	"a block": "tags:\n  - ai\n  - agents\n",
	"a block at the margin": "tags:\n- ai\n- agents\n",
	"a block with a comment": "tags:\n- ai\n# later\n- agents\n",
};

describe("setFrontMatterList and deleteFrontMatterField", () => {
	const around = (field: string) => `---\ntitle: "T" # mine\n${field}\n# About the hero\nhero: x.png\n---\n\n- a list\ntags: in the body\n`;

	it.each(Object.entries(LISTS))("replaces and deletes %s, and keeps every other byte (REQ-32)", (_name, field) => {
		for (const eol of ["\n", "\r\n"]) {
			const file = (text: string) => around(text).replaceAll("\n", eol);
			expect(setFrontMatterList(file(field), "tags", ["writing", "ai"])).toBe(file("tags: [writing, ai]\n"));
			expect(deleteFrontMatterField(file(field), "tags")).toBe(file(""));
			expect(setFrontMatterField(file(field), "title", "New")).toBe(file(field).replace('"T" # mine', "New"));
		}
	});

	it("adds a missing list, quotes what YAML would misread, and leaves a missing field alone", () => {
		const next = setFrontMatterList("---\nstage: draft\n---\n", "tags", ["ai", "2026", "a, b", "c#", "x: y"]);
		expect(next).toBe('---\nstage: draft\ntags: [ai, "2026", "a, b", c#, "x: y"]\n---\n');
		expect(parseFrontMatter(next).data.tags).toEqual(["ai", "2026", "a, b", "c#", "x: y"]);
		expect(setFrontMatterList("---\nstage: draft\n---\n", "tags", Array.from({ length: 30 }, (_, i) => `tag-${i}`)).split("\n")).toHaveLength(5);
		expect(deleteFrontMatterField("---\nstage: draft\n---\n", "tags")).toBe("---\nstage: draft\n---\n");
	});

	it("refuses a write that would change another field", () => {
		const anchored = "---\ndescription: &d Same\nexcerpt: *d\n---\n";
		expect(() => deleteFrontMatterField(anchored, "description")).toThrow();
		expect(() => setFrontMatterField(anchored, "description", "New")).toThrow();
		// A value whose last line starts at the margin.
		expect(() => deleteFrontMatterField("---\ntags: [ai,\nagents: 1]\nhero: x\n---\n", "tags")).toThrow();
		expect(() => setFrontMatterField("---\ntitle: A\ntitle: B\n---\n", "title", "C")).toThrow();
	});
});

describe("cleanField", () => {
	it("trims and collapses whitespace, newlines included", () => {
		expect(cleanField("  Who   gets\n\nhurt?\t ")).toBe("Who gets hurt?");
		expect(cleanField(" \n ")).toBe("");
	});
});

describe("takeProposal", () => {
	it("takes the last block off the reply, also from a json fence", () => {
		expect(takeProposal('Who?\n\n<proposal>{"point":"P"}</proposal>\n\n')).toEqual({ reply: "Who?", data: { point: "P" } });
		expect(takeProposal('Here.\n<proposal>\n```json\n{"title": "Fenced"}\n```\n</proposal>')).toEqual({ reply: "Here.", data: { title: "Fenced" } });
		const two = 'A <proposal>{"title":"Old"}</proposal>\nB\n<proposal>{"title":"New"}</proposal>';
		expect(takeProposal(two)).toEqual({ reply: 'A <proposal>{"title":"Old"}</proposal>\nB', data: { title: "New" } });
	});

	it("keeps the whole text when the JSON isn't an object, or the block isn't last", () => {
		for (const text of [
			'Hmm.\n<proposal>{"title": "Unclosed</proposal>',
			"Hmm.\n<proposal>title: Not JSON</proposal>",
			"Hmm.\n<proposal>[1, 2]</proposal>",
			"Just talk.",
			'Before <proposal>{"title":"T"}</proposal> and after.',
		]) {
			expect(takeProposal(text), text).toEqual({ reply: text });
		}
	});

	it("hides an unclosed trailing block while the reply streams", () => {
		expect(takeProposal("Three options.\n\n<proposal")).toEqual({ reply: "Three options." });
		expect(takeProposal('Ok.\n<proposal>{"point": "Half')).toEqual({ reply: "Ok." });
	});
});
