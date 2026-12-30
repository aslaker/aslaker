// @vitest-environment node
import { describe, expect, it } from "vitest";

import { postFields, type PostFields } from "./finish.ts";
import { failedText, linksRow, preflightRows, summary, type RowId } from "./preflight.ts";

const GOOD: PostFields = { title: "T", point: "", audience: "", description: "D", excerpt: "E", tags: ["ai"], hero: "x.png", heroAlt: "Alt" };
const rows = (fields: Partial<PostFields> = {}, post = "Text", tagList: string[] | null = ["ai"]) => preflightRows({ fields: { ...GOOD, ...fields }, post, tagList });
const row = (id: RowId, ...args: Parameters<typeof rows>) => rows(...args).find((r) => r.id === id)!;

describe("the preflight rows (REQ-72, REQ-90)", () => {
	it("passes a finished post", () => {
		expect(rows().map((r) => r.result)).toEqual(Array(7).fill("pass"));
		expect(failedText(rows())).toBeNull();
		expect(summary(rows())).toBe("All pass");
	});

	it.each<[RowId, Partial<PostFields>, string, string]>([
		["title", { title: " " }, "fail", "Empty"],
		["description", { description: "" }, "fail", "Empty"],
		["description", { description: "x".repeat(160) }, "pass", "160 of 160 characters"],
		["description", { description: "x".repeat(161) }, "warn", "161 of 160 characters"],
		["excerpt", { excerpt: "" }, "warn", "Empty, uses the description"],
		["excerpt", { excerpt: "x".repeat(161) }, "warn", "161 of 160 characters"],
		["tags", { tags: [] }, "fail", "Add at least one"],
		["tag-list", { tags: [] }, "pass", "No tags to check"],
		["tag-list", { tags: ["ai", "agents"] }, "warn", "1 tag isn't on the tag list yet. Add it in a normal commit (`finish-writing`) before you publish."],
		["tag-list", { tags: ["x", "agents"] }, "warn", "2 tags aren't on the tag list yet. Add them in a normal commit (`finish-writing`) before you publish."],
		["hero", { hero: "", heroAlt: null }, "warn", "No hero image"],
		["hero", { heroAlt: null }, "fail", "Write it, or mark it decorative"],
		["hero", { heroAlt: "" }, "pass", "Marked decorative"],
	])("%s with %j: %s", (id, fields, result, why) => {
		expect(row(id, fields)).toMatchObject({ result, why });
	});

	it("finds a TODO or an empty checkbox anywhere in post.md, and counts every tag as new without a list", () => {
		expect(row("todos", {}, "---\ntitle: TODO\n---\n- [ ] x")).toMatchObject({ result: "fail", why: "Found 2 in post.md" });
		expect(row("todos", {}, "- [x] done, todo")).toMatchObject({ result: "pass" });
		expect(row("tag-list", {}, "", null).result).toBe("warn");
	});

	it("reads the fields of a file as the server does", () => {
		const post = "---\ntitle: T\nstage: draft\nhero: x.png\n---\nText";
		expect(failedText(preflightRows({ fields: postFields({ "post.md": post }), post, tagList: null }))).toBe("Preflight has 3 fails: Description length, Tags, Hero alt text");
	});
});

it("names each bad link, the failed ones first (REQ-91, REQ-92)", () => {
	expect(linksRow([])).toMatchObject({ result: "pass", why: "No links in post.md" });
	expect(linksRow([{ link: "/a", result: "pass", why: "" }])).toMatchObject({ result: "pass", why: "1 link checked" });
	const slow = { link: "https://slow.dev", result: "warn", why: "timed out" } as const;
	expect(linksRow([slow])).toMatchObject({ result: "warn", why: "https://slow.dev: timed out" });
	const failing = linksRow([slow, { link: "/gone", result: "fail", why: "404" }]);
	expect(failing).toMatchObject({ result: "fail", why: "/gone: 404\nhttps://slow.dev: timed out" });
	expect(summary([...rows({ excerpt: "" }), failing])).toBe("1 fail · 1 warning");
});
