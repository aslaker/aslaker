// @vitest-environment jsdom
// The editing state, and AD-7's round trip: every post and every awkward file
// through the real editor state and back, byte for byte.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { joinFile, setFrontMatterField, splitFile } from "../shared/front-matter.ts";
import { POST_FILES, type PostFiles, type PostView } from "../shared/post.ts";
import {
	editedFiles,
	fieldOf,
	isDirty,
	keepEdits,
	lineEnding,
	markSent,
	openView,
	pendingFiles,
	receiveView,
	restoreBuffer,
	setField,
	setText,
	textOf,
} from "./editing.ts";
import { editorBase, lookOf, TOOLS } from "./markdown.ts";

const FRONT = "---\ntitle: A  # why\nstage: draft\n---\n";
const FIXTURES: Record<string, string> = {
	plain: `${FRONT}\nHello.\n`,
	CRLF: `${FRONT}\nOne.\n\nTwo.\n`.replaceAll("\n", "\r\n"),
	"mixed endings": `${FRONT}\nOne.\r\nTwo.\nThree.\r\n`,
	"CRLF body under LF front matter": `${FRONT}\nOne.\r\nTwo.\r\n`,
	"a lone CR": `${FRONT}\nOne.\rTwo.\n`,
	"trailing spaces": `${FRONT}\nBreak  \nhere \t\n   \n`,
	"no final newline": `${FRONT}\nHello`,
	"no blank line": `${FRONT}Hello\n`,
	"many blank lines": `${FRONT}\n\n  \n\nHello\n\n\n\n`,
	table: `${FRONT}\n| a | b |\n|---|:-:|\n| 1 | 2 \\| 3 |\n`,
	HTML: `${FRONT}\n<details><summary>x</summary>\n\n*y*\n</details>\n<!-- note -->\n`,
	footnotes: `${FRONT}\nText[^1] and [ref][r].\n\n[^1]: Note\n    more\n[r]: https://x.y "T"\n`,
	"markers of every kind": `${FRONT}\n* a\n+ b\n- c\n1) d\n__e__ *f* ~~g~~\n***\n\`\`\`js\n\tcode\n\`\`\`\nSetext\n===\n\\*no\\*\n`,
	BOM: `\uFEFF${FRONT}\nHello.\n`,
	"unusual characters": `${FRONT}\nA\u00A0b\u200Bc\u2028d “e” 👩‍💻\n`,
	"only front matter": FRONT,
	"front matter with no newline": FRONT.trimEnd(),
	"no front matter": "Notes only\n---\nMore\n",
	empty: "",
};
const posts = path.resolve(import.meta.dirname, "../../../../posts");
for (const slug of readdirSync(posts, { withFileTypes: true }).filter((e) => e.isDirectory())) {
	for (const name of readdirSync(path.join(posts, slug.name))) FIXTURES[`${slug.name}/${name}`] = readFileSync(path.join(posts, slug.name, name), "utf8");
}

const editor = (text: string, lineSeparator = "\n") => {
	const parent = document.createElement("div");
	return new EditorView({ parent, state: EditorState.create({ doc: text, extensions: [editorBase(lineSeparator, { label: "x" }), lookOf(false)] }) });
};

describe("round trip (REQ-32, REQ-35, AD-7)", () => {
	it.each(Object.entries(FIXTURES))("%s", (_name, file) => {
		const parts = splitFile(file);
		expect(parts.front + parts.text).toBe(file);
		expect(parts.text).not.toMatch(/^---\r?\ntitle/);
		const view = editor(parts.text, lineEnding(parts));
		expect(joinFile(parts, view.state.sliceDoc())).toBe(file);

		// An edit and its undoing give the same bytes too.
		view.dispatch({ changes: { from: 0, insert: "x" } });
		expect(joinFile(parts, view.state.sliceDoc())).toBe(`${parts.front}${parts.text === "" ? joinFile(parts, "x").slice(parts.front.length) : `x${parts.text}`}`);
		view.dispatch({ changes: { from: 0, to: 1 } });
		expect(joinFile(parts, view.state.sliceDoc())).toBe(file);
		view.destroy();
	});

	it("uses CRLF only when every ending is one", () => {
		const of = (file: string) => lineEnding(splitFile(file));
		expect(of(FIXTURES.CRLF!)).toBe("\r\n");
		expect([FIXTURES["mixed endings"]!, FIXTURES["CRLF body under LF front matter"]!, "", "a"].map(of)).toEqual(["\n", "\n", "\n", "\n"]);
	});

	it("starts a file's first text below a blank line", () => {
		expect(joinFile(splitFile(FRONT), "Hi")).toBe(`${FRONT}\nHi`);
		expect(joinFile(splitFile(`${FRONT}\n`), "Hi")).toBe(`${FRONT}\nHi`);
		expect(joinFile(splitFile(FRONT.trimEnd()), "Hi")).toBe(`${FRONT}\nHi`);
		expect(joinFile(splitFile(""), "Hi")).toBe("Hi");
	});
});

describe("the toolbar", () => {
	const format = (name: string, text: string, from: number, to = from) => {
		const view = editor(text);
		view.dispatch({ selection: { anchor: from, head: to } });
		TOOLS.find((t) => t.name === name)!.run(view);
		const { from: a, to: b } = view.state.selection.main;
		const result = [view.state.sliceDoc(), view.state.sliceDoc(a, b)];
		view.destroy();
		return result;
	};
	it.each([
		["Bold", "a b", 2, 3, "a **b**", "b"],
		["Bold", "a **b**", 4, 5, "a b", "b"],
		["Bold", "a **b**", 2, 7, "a b", "b"],
		["Italic", "**b**", 2, 3, "***b***", "b"],
		["Italic", "***b***", 3, 4, "**b**", "b"],
		["Italic", "a", 1, 1, "a**", ""],
		["Heading 2", "### a\nb", 5, 5, "## a\nb", ""],
		["Heading 2", "## a", 4, 4, "a", ""],
		["List", "a\n\nb", 0, 4, "- a\n\n- b", "a\n\n- b"],
		["Quote", "> a\n> b", 0, 7, "a\nb", "a\nb"],
		["Code", "a b", 2, 3, "a `b`", "b"],
		["Link", "a b", 2, 3, "a [b](https://)", "https://"],
		["Image", "", 0, 0, "![alt text](https://)", "https://"],
	] as const)("%s: %j", (name, text, from, to, after, selected) => {
		const [doc, sel] = format(name, text, from, to);
		expect(doc).toBe(after);
		if (name !== "List") expect(sel).toBe(selected);
	});
	it("fences several lines", () => {
		expect(format("Code", "a\nb", 0, 3)[0]).toBe("```\na\nb\n```");
	});
});

describe("the editor's look", () => {
	it("hides markers and keeps them in the text", () => {
		const text = "## Head\n\nSome **bold** and [a link](https://x.y).";
		const view = editor(text);
		expect(view.contentDOM.textContent).toBe("HeadSome bold and a link.");
		expect(view.contentDOM.querySelector(".ws-md-h2")).not.toBeNull();
		expect(view.state.sliceDoc()).toBe(text);
		view.destroy();
	});
});

let hash = 0;
const viewOf = (files: PostFiles, extra: Partial<PostView> = {}) =>
	({ slug: "a", files, contentHash: `h${++hash}`, step: "seed", readOnly: false, ...extra }) as PostView;
const file = (text: string, stage = "seed") => `---\nstage: ${stage}\n---\n\n${text}`;

describe("editing state", () => {
	it("is dirty only while the text differs, and never writes an empty new file", () => {
		let e = openView(viewOf({ "seed.md": file("A") }));
		expect(textOf(e, "seed.md")).toBe("A");
		e = setText(e, "seed.md", "AB");
		e = setText(e, "notes.md", "");
		expect(pendingFiles(e)).toEqual({ "seed.md": file("AB") });
		expect(editedFiles(e)).toEqual({ "seed.md": file("AB") });
		expect(isDirty(setText(e, "seed.md", "A"))).toBe(false);
		expect(pendingFiles(setText(e, "notes.md", "N"))["notes.md"]).toBe("N");
	});

	it("keeps what was typed during a save, and the stage the save moved", () => {
		let e = markSent(setText(openView(viewOf({ "seed.md": file("A") })), "seed.md", "AB"));
		e = setText(e, "seed.md", "ABC");
		const next = receiveView(e, viewOf({ "seed.md": file("AB", "growing") }), true)!;
		expect(pendingFiles(next)).toEqual({ "seed.md": file("ABC", "growing") });
		expect(isDirty(receiveView(setText(e, "seed.md", "AB"), viewOf({ "seed.md": file("AB", "growing") }), true)!)).toBe(false);
	});

	it("doesn't add blank lines typed at the top again on every save", () => {
		let e = markSent(setText(openView(viewOf({ "seed.md": file("A") })), "seed.md", "\n\nA"));
		const saved = pendingFiles(e)["seed.md"]!;
		e = receiveView(e, viewOf({ "seed.md": setFrontMatterField(saved, "stage", "growing") }), true)!;
		expect(isDirty(e)).toBe(false);
		e = setText(e, "seed.md", "\n\nAB");
		expect(pendingFiles(e)["seed.md"]).toBe(file("\n\nAB", "growing"));
	});

	it("asks when someone else changed the disk, even in another part of the file (REQ-31)", () => {
		const e = setText(openView(viewOf({ "seed.md": file("A") })), "seed.md", "AB");
		expect(receiveView(e, viewOf({ "seed.md": file("A", "ready") }), false)).toBeNull();
		expect(receiveView(e, viewOf({ "seed.md": file("Other") }), true)).toBeNull();
		// The same edit made outside is no conflict.
		expect(isDirty(receiveView(e, viewOf({ "seed.md": file("AB") }), false)!)).toBe(false);
		// Nothing typed: takes the new text.
		expect(textOf(receiveView(openView(viewOf({ "seed.md": file("A") })), viewOf({ "seed.md": file("B") }), false)!, "seed.md")).toBe("B");
	});

	it("keeps mine on the disk's front matter, or on the last good one", () => {
		const e = setText(openView(viewOf({ "seed.md": file("A") })), "seed.md", "Mine");
		expect(pendingFiles(keepEdits(e, viewOf({ "seed.md": file("B", "ready") })))).toEqual({ "seed.md": file("Mine", "ready") });
		expect(pendingFiles(keepEdits(e, viewOf({ "seed.md": "broken" })))).toEqual({ "seed.md": file("Mine") });
		expect(pendingFiles(keepEdits(e, viewOf({})))).toEqual({ "seed.md": file("Mine") });
	});

	it("restores a buffer, and says when the disk changed since (REQ-16.1)", () => {
		const files = { "seed.md": file("Typed") };
		const view = viewOf({ "seed.md": file("A") });
		const fresh = restoreBuffer({ ...view, buffer: { base: view.contentHash, files, savedAt: "x" } })!;
		expect(fresh.stale).toBe(false);
		expect(pendingFiles(fresh.editing)).toEqual(files);
		expect(restoreBuffer({ ...view, buffer: { base: "old", files, savedAt: "x" } })!.stale).toBe(true);
		expect(restoreBuffer(view)).toBeNull();
	});

	describe("Shape's fields", () => {
		const seed = "---\nstage: growing\ntitle:\npoint:\n---\n\nA";
		const post = (title: string, stage = "growing") => `---\ntitle: ${title}\nstage: ${stage}\n---\n`;

		it("are unsaved edits, together with the text (REQ-36.2)", () => {
			let e = setField(openView(viewOf({ "seed.md": seed })), "point", "P");
			e = setText(e, "seed.md", "AB");
			expect(pendingFiles(e)).toEqual({ "seed.md": `${seed.replace("point:", "point: P")}B` });
			e = setField(e, "title", "T");
			expect(pendingFiles(e)).toEqual({ "seed.md": `${seed}B`, "post.md": "---\ntitle: T\nstage: growing\npoint: P\n---\n" });
			expect(fieldOf(e, "title")).toBe("T");
		});

		it("survive a save that ran while Adam typed on, and a buffer", () => {
			let e = markSent(setField(openView(viewOf({ "seed.md": seed })), "title", "T"));
			e = setField(e, "title", "Tw");
			const next = receiveView(e, viewOf({ "seed.md": seed, "post.md": post("T", "ready") }), true)!;
			expect(pendingFiles(next)).toEqual({ "post.md": post("Tw", "ready") });
			expect(isDirty(receiveView(setField(e, "title", "T"), viewOf({ "seed.md": seed, "post.md": post("T") }), true)!)).toBe(false);

			const view = viewOf({ "seed.md": seed });
			const restored = restoreBuffer({ ...view, buffer: { base: view.contentHash, files: { "post.md": post("Kept") }, savedAt: "x" } })!;
			expect(fieldOf(restored.editing, "title")).toBe("Kept");
			expect(pendingFiles(restored.editing)).toEqual({ "post.md": post("Kept") });
		});

		it("conflict with a change from outside", () => {
			const e = setField(openView(viewOf({ "post.md": post("A") })), "title", "Mine");
			expect(receiveView(e, viewOf({ "post.md": post("Theirs") }), false)).toBeNull();
			expect(receiveView(e, viewOf({ "post.md": post("Theirs") }), true)).toBeNull();
			expect(pendingFiles(keepEdits(e, viewOf({ "post.md": post("Theirs") })))).toEqual({ "post.md": post("Mine") });
		});

		it("aren't an edit while the title is only emptied", () => {
			const e = setField(openView(viewOf({ "post.md": post("A") })), "title", "");
			expect(isDirty(e)).toBe(false);
			expect(fieldOf(e, "title")).toBe("");
		});
	});

	it("knows every post file", () => {
		expect(Object.keys(openView(viewOf({})).parts)).toEqual([...POST_FILES]);
	});
});
