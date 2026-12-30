// @vitest-environment node
import { describe, expect, it } from "vitest";

import { provenanceText, readOnlyText, relativeTime, sourceName, stepFromCommits, stepFromStage } from "./post.ts";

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

describe("labels", () => {
	it("gives the badge's read-only text", () => {
		expect(readOnlyText({ reason: "wrong-post", worktreePost: "b", branch: "blog/b" })).toBe("Read-only · this worktree is for b");
		expect(readOnlyText({ reason: "not-blog-branch", branch: "main" })).toBe("Read-only · on main, not blog/<slug>");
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
