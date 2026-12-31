// @vitest-environment node
import { describe, expect, it } from "vitest";

import { fallbackSummary, splitChangeNote } from "./draft.ts";

describe("splitChangeNote", () => {
	it("takes the trailing change note off the post (REQ-23)", () => {
		expect(splitChangeNote("# Title\n\nBody.\n<!-- change: Added an example -->")).toEqual({
			post: "# Title\n\nBody.",
			summary: "Added an example",
		});
		expect(splitChangeNote("Body.\n\n<!--change:   First   draft -->\n\n")).toEqual({
			post: "Body.",
			summary: "First draft",
		});
	});

	it("uses the last note when there are several, and keeps comments in the body", () => {
		expect(splitChangeNote("A <!-- keep --> B\n<!-- change: one -->\nC\n<!-- change: two -->")).toEqual({
			post: "A <!-- keep --> B\n<!-- change: one -->\nC",
			summary: "two",
		});
	});

	it("leaves a reply without a note as it is", () => {
		expect(splitChangeNote("# Title\n\nBody.\n")).toEqual({ post: "# Title\n\nBody.\n" });
		expect(splitChangeNote("Body.\n<!-- change: x --> then more")).toEqual({ post: "Body.\n<!-- change: x --> then more" });
	});

	it("drops an unclosed trailing <!-- while the note streams in", () => {
		expect(splitChangeNote("Body.\n<!--")).toEqual({ post: "Body." });
		expect(splitChangeNote("Body.\n<!-- change: Added an ex")).toEqual({ post: "Body." });
	});

	it("gives no summary for an empty note", () => {
		expect(splitChangeNote("Body.\n<!-- change: -->")).toEqual({ post: "Body." });
	});
});

describe("fallbackSummary", () => {
	it("calls the first version the first draft", () => {
		expect(fallbackSummary(undefined, "Anything")).toBe("First draft");
	});

	it("counts the paragraphs that changed", () => {
		expect(fallbackSummary("A\n\nB\n\nC", "A\n\nB2\n\nC\n\nD")).toBe("Changed 2 of 4 paragraphs");
		expect(fallbackSummary("A\n\nB", "A\r\n\r\nB")).toBe("Changed 0 of 2 paragraphs");
	});
});
