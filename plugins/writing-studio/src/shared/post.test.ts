// @vitest-environment node
import { describe, expect, it } from "vitest";

import { countWords, readingTime } from "../../../../src/lib/blog.ts";
import {
	filesOfStep,
	lengthText,
	provenanceText,
	readOnlyText,
	relativeTime,
	seedIsEmpty,
	sourceName,
	stageAfter,
	stepFromCommits,
	stepFromStage,
	unmetGate,
} from "./post.ts";

describe("steps", () => {
	it.each([
		["seed", "seed"],
		["growing", "seed"],
		["ready", "draft"],
		["draft", "revise"],
		["published", "revise"],
	] as const)("a post at %s with no recorded step opens at %s (REQ-08)", (stage, step) => {
		expect(stepFromStage(stage)).toBe(step);
	});

	it("has no step without a valid stage", () => {
		expect(stepFromStage(null)).toBeNull();
	});

	it("takes the newest Studio-Step, skipping missing and unknown values (REQ-09.1)", () => {
		expect(stepFromCommits([{ step: "" }, { step: "polish" }, { step: "Shape" }, { step: "seed" }])).toBe("shape");
		expect(stepFromCommits([{ step: "polish" }])).toBeNull();
	});
});

describe("stages and gates", () => {
	it.each([
		["seed", "shape", "growing"],
		["growing", "draft", "ready"],
		["ready", "revise", "draft"],
		["draft", "finish", "draft"],
		["draft", "publish", "draft"],
		["published", "revise", "published"],
		["published", "seed", "published"],
		["ready", "seed", "ready"],
	] as const)("a %s post entering %s is %s: the stage only moves up (REQ-14)", (stage, step, after) => {
		expect(stageAfter(stage, step)).toBe(after);
	});

	const seed = (body: string) => ({ "seed.md": `---\nstage: seed\n---\n${body}` });
	it.each([
		["", true],
		["\n## Seed\n\n## Notes\n", true],
		["\r\n## Seed\r\n\r\n<!-- one\nsentence -->\r\n", true],
		["\n- \n1. \n", true],
		["\n## Seed\n\nA thought", false],
		["\n#hashtag\n", false],
		["\n## Notes\n\n- one\n", false],
	])("a seed of %j is empty: %s (REQ-12.1)", (body, empty) => {
		expect(seedIsEmpty(seed(body))).toBe(empty);
		expect(unmetGate("seed", seed(body))).toBe(empty ? "Needs a seed" : null);
	});

	it("reads the seed from post.md when there's no seed.md", () => {
		expect(seedIsEmpty({ "post.md": "---\nstage: seed\n---\nText" })).toBe(false);
		expect(seedIsEmpty({ "notes.md": "Notes" })).toBe(true);
	});

	it("keeps each step's gate (REQ-12)", () => {
		const shaped = "---\ntitle: T\npoint: P\naudience: A\n---\n";
		expect(unmetGate("shape", { "post.md": shaped })).toBeNull();
		expect(unmetGate("shape", { "post.md": shaped.replace("P", "") })).toBe("Needs a title, point and audience");
		expect(unmetGate("shape", { "post.md": "broken" })).toBe("Needs a title, point and audience");
		expect(unmetGate("draft", { "post.md": shaped })).toBe("Needs a draft in post.md");
		expect(unmetGate("revise", { "post.md": `${shaped}Text` })).toBeNull();
		expect(unmetGate("finish", { "post.md": `${shaped}Text` })).toBe("Preflight has 2 fails: Description length, Tags");
		expect(unmetGate("finish", { "post.md": `${shaped.replace("title", "description: D\ntags: [ai]\ntitle")}Text` })).toBeNull();
	});

	it("edits seed.md and notes.md in Seed, and post.md after", () => {
		const both = { "seed.md": "", "post.md": "" };
		expect(filesOfStep("seed", both)).toEqual(["seed.md", "notes.md"]);
		expect(filesOfStep("seed", { "post.md": "" })).toEqual(["post.md"]);
		expect(filesOfStep("revise", both)).toEqual(["post.md"]);
		expect(filesOfStep("shape", both)).toEqual(["seed.md"]);
		expect(filesOfStep("shape", { "post.md": "" })).toEqual(["post.md"]);
	});

	it("counts words and reading time as the site does", () => {
		for (const text of ["", "One", "# A - b", "word ".repeat(450)]) {
			const words = countWords(text);
			expect(lengthText(text)).toBe(`${words} word${words === 1 ? "" : "s"} · ${readingTime(text)} min read`);
		}
	});
});

describe("labels", () => {
	it("gives the badge's read-only text", () => {
		expect(readOnlyText({ reason: "wrong-post", worktreePost: "b", branch: "blog/b" })).toBe("Read-only · this worktree is for b");
		expect(readOnlyText({ reason: "not-blog-branch", branch: "main" })).toBe("Read-only · on main, not blog/<slug>");
		expect(readOnlyText({ reason: "no-git", branch: null })).toBe("Can't save · not a git worktree");
		expect(readOnlyText({ reason: "not-blog-branch", branch: null })).toBe("Read-only · on a detached HEAD, not blog/<slug>");
	});

	it("names who planted a post", () => {
		const at = "2026-12-01T00:00:00Z";
		const agent = { kind: "agent", author: "duet", at } as const;
		const human = { kind: "human", author: "Adam", at } as const;
		const outside = { kind: "outside", author: "Adam", at } as const;
		expect([agent, human, outside, null].map(provenanceText)).toEqual([
			"Planted by Duet",
			"Planted by you",
			"Outside studio · Adam",
			"Not committed yet",
		]);
		expect([agent, human, outside, null].map(sourceName)).toEqual(["Duet", "Studio", "Outside studio", "Not committed"]);
	});

	it.each([
		["2026-12-29T11:59:30Z", "just now"],
		["2026-12-29T13:00:00Z", "just now"],
		["2026-12-29T11:59:00Z", "1 minute ago"],
		["2026-12-29T09:00:00Z", "3 hours ago"],
		["2026-12-27T12:00:00Z", "2 days ago"],
		["2026-10-29T12:00:00Z", "2 months ago"],
		["2025-12-01T12:00:00Z", "1 year ago"],
	])("%s is %s", (iso, text) => {
		expect(relativeTime(iso, Date.parse("2026-12-29T12:00:00Z"))).toBe(text);
	});
});
