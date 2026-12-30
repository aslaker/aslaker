// @vitest-environment node
import { describe, expect, it } from "vitest";

import { addTag, cleanTag, countChars, isNewTag, postFields, tagOptions, takeSuggestion, withPostFields, type PostFields } from "./finish.ts";

const POST = `---
title: "A post" # mine
stage: draft
description: >-
  Two lines
  of text.
tags:
- ai
- agents
# about the hero
hero: blog/a/0123456789ab-x.png
heroAlt: ""
custom: { kept: as it is }
---

The body. tags: [no]
`;
const change = (typed: Partial<PostFields>, file = POST) => withPostFields({ "post.md": file }, typed)["post.md"];

describe("Finish's fields in post.md", () => {
	it("reads every field, and tells decorative from not written yet", () => {
		expect(postFields({ "post.md": POST })).toMatchObject({ title: "A post", description: "Two lines of text.", excerpt: "", tags: ["ai", "agents"], hero: "blog/a/0123456789ab-x.png", heroAlt: "" });
		expect(postFields({ "post.md": POST.replace('heroAlt: ""\n', "") }).heroAlt).toBeNull();
		// Only blanks is nothing written either.
		expect(postFields({ "post.md": POST.replace('heroAlt: ""', 'heroAlt: "  "') }).heroAlt).toBeNull();
		expect(postFields({})).toMatchObject({ description: "", tags: [], hero: "", heroAlt: null });
	});

	it.each(["\n", "\r\n"])("changes only the field it's about, with %j line endings (REQ-32)", (eol) => {
		const file = POST.replaceAll("\n", eol);
		const at = (text: string) => text.replaceAll("\n", eol);
		const cases: [Partial<PostFields>, string, string][] = [
			[{ description: "New: one" }, "description: >-\n  Two lines\n  of text.\n", 'description: "New: one"\n'],
			[{ description: "" }, "description: >-\n  Two lines\n  of text.\n", ""],
			[{ tags: ["ai", "writing"] }, "tags:\n- ai\n- agents\n", "tags: [ai, writing]\n"],
			[{ tags: [] }, "tags:\n- ai\n- agents\n", ""],
			[{ heroAlt: "A stack of paper" }, 'heroAlt: ""\n', "heroAlt: A stack of paper\n"],
			[{ heroAlt: null }, 'heroAlt: ""\n', ""],
			[{ hero: "", heroAlt: null }, 'hero: blog/a/0123456789ab-x.png\nheroAlt: ""\n', ""],
			[{ excerpt: " Short\n text " }, "as it is }\n", "as it is }\nexcerpt: Short text\n"],
			[{ title: "B" }, '"A post" # mine', "B"],
		];
		for (const [typed, from, to] of cases) expect(change(typed, file), JSON.stringify(typed)).toBe(file.replace(at(from), at(to)));
	});

	it("changes nothing for a value the file already has", () => {
		expect(withPostFields({ "post.md": POST }, { description: "Two  lines of\ntext. ", tags: ["ai", "agents"], heroAlt: "", excerpt: "  ", title: "A post" })).toEqual({});
		// Blanks typed as alt text are no alt text, never "decorative".
		expect(change({ heroAlt: "  " })).toBe(POST.replace('heroAlt: ""\n', ""));
		expect(withPostFields({ "seed.md": "---\nstage: seed\n---\n" }, { description: "D" })).toEqual({});
	});

	it("names a field whose lines it can't change, and still changes the others", () => {
		const refused: string[] = [];
		const file = "---\ntitle: T\ndescription: &d D\nexcerpt: *d\n---\n";
		expect(withPostFields({ "post.md": file }, { description: "New", tags: ["ai"] }, refused)).toEqual({ "post.md": file.replace("*d\n", "*d\ntags: [ai]\n") });
		expect(refused).toEqual(["description"]);
	});
});

describe("tags (REQ-65, REQ-65.1)", () => {
	const list = ["ai", "agent tools", "GitHub", "fair use"];
	it("cleans a tag, keeps the list's spelling and adds none twice", () => {
		expect(cleanTag("  Agent \n Tools ", list)).toBe("agent tools");
		expect(cleanTag("github", list)).toBe("GitHub");
		expect(cleanTag("New Thing", null)).toBe("new thing");
		expect(addTag(["ai"], "AI", list)).toEqual(["ai"]);
		expect(addTag(["ai"], " ", list)).toEqual(["ai"]);
		expect(addTag(["ai"], "agents", list)).toEqual(["ai", "agents"]);
		expect([isNewTag("ai", list), isNewTag("agents", list), isNewTag("ai", null)]).toEqual([false, true, true]);
	});

	it("offers what starts with the text, then what has it, then the text as new", () => {
		expect(tagOptions("ai", [], list)).toEqual([{ tag: "ai", isNew: false }, { tag: "fair use", isNew: false }]);
		expect(tagOptions("A", ["ai"], list).map((o) => o.tag)).toEqual(["agent tools", "fair use", "a"]);
		expect(tagOptions("", ["ai"], list).map((o) => o.tag)).toEqual(["agent tools", "GitHub", "fair use"]);
		expect(tagOptions("agents", ["agents"], list)).toEqual([]);
		expect(tagOptions("agents", [], null)).toEqual([{ tag: "agents", isNew: true }]);
	});
});

it("takes a suggestion's reason and its usable texts (REQ-62)", () => {
	expect(takeSuggestion("title", 'Why.\n<proposal>{"titles": [" A ", "B", "A", 3, "", "C", "D"]}</proposal>')).toEqual({ reason: "Why.", texts: ["A", "B", "C"] });
	expect(takeSuggestion("excerpt", 'Why.\n<proposal>{"excerpt": "One\\nline"}</proposal>')).toEqual({ reason: "Why.", texts: ["One line"] });
	expect(takeSuggestion("excerpt", 'Why.\n<proposal>{"description": "Not asked"}</proposal>').texts).toEqual([]);
	expect(takeSuggestion("description", "Just talk.").texts).toEqual([]);
	expect(countChars("  é👍 ")).toBe(2);
});
