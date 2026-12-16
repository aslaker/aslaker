// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { TurnLine } from "../server/types.ts";
import { fallbackSummary, splitChangeNote, versionsOf } from "./draft.ts";

const at = "2026-12-16T10:00:00.000Z";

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

describe("versionsOf", () => {
	it("numbers finished Drafter replies in file order, skipping stopped, failed and commenter replies", () => {
		const turns: TurnLine[] = [
			{ role: "user", text: "Write the first draft.", at },
			// A story 1 line: no target, version or summary.
			{ role: "agent", agentId: "drafter", text: "# One", at },
			{ role: "user", text: "Again", at, target: "all" },
			{ role: "agent", agentId: "clio", text: "Punchier hook.", at },
			{ role: "agent", agentId: "drafter", text: "# Half", at, stopped: true },
			{ role: "agent", agentId: "drafter", text: "", at, error: "API overloaded" },
			{ role: "agent", agentId: "drafter", text: "# Two", at, version: 2, summary: "Tightened it" },
		];
		expect(versionsOf(turns)).toEqual([
			{ version: 1, text: "# One" },
			{ version: 2, text: "# Two", summary: "Tightened it" },
		]);
	});

	it("returns nothing before the first version", () => {
		expect(versionsOf([{ role: "user", text: "Hi", at }])).toEqual([]);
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
