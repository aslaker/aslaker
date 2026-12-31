import { describe, expect, it } from "vitest";

import type { AgentId } from "../server/types.ts";
import { addressees, joinThreads, keepable, latestProposals, sendNotice, settingText, splitProposals, type AgentLine, type SettingResult, type ThreadFile, type UserLine } from "./agents.ts";
import { cleanNote, draftBody, versionsInGit, versionSubject } from "./draft.ts";
import { fieldsOf, newPost, withFields } from "./shape.ts";

const on = (provider: "claude" | "codex"): SettingResult => ({ setting: { provider, model: "m", effort: "high" }, file: "f" });
const all = { drafter: on("claude"), clio: on("claude"), editor: on("claude"), skeptic: on("claude") };

describe("settings and the send notice (REQ-50, REQ-54)", () => {
	it("names each company once, for the agents asked", () => {
		const draft = addressees("all", "draft");
		expect(settingText({ provider: "claude", model: "opus", effort: "high" })).toBe("claude/opus · high");
		expect(sendNotice(draft, all)).toBe("Sends this post to Anthropic with your Claude Code login");
		const mixed = { ...all, skeptic: on("codex") };
		expect(sendNotice(draft, mixed)).toBe("Sends this post to Anthropic and OpenAI with your Claude Code and Codex logins");
		expect(sendNotice(["clio"], mixed)).toBe("Sends this post to Anthropic with your Claude Code login");
		expect(sendNotice(["skeptic"], mixed)).toBe("Sends this post to OpenAI with your Codex login");
		const broken = { ...all, skeptic: { error: { file: "f", message: "x" } } };
		expect(sendNotice(draft, broken)).toBe("Sends this post to Anthropic with your Claude Code login");
		expect(sendNotice(["skeptic"], broken)).toMatch(/^Sends nothing/);
	});

	it("counts only the step's agents", () => {
		expect(addressees("all", "shape")).toEqual(["clio", "skeptic"]);
		expect(addressees("drafter", "shape")).toEqual([]);
		expect(addressees("all", "revise")).toEqual([]);
	});
});

const user = (round: string, at: string): UserLine => ({ role: "user", round, at, step: "shape", text: "x", target: "all" });
const line = (round: string, at: string, extra: Partial<AgentLine> = {}): AgentLine => ({ role: "agent", round, started: at, at, text: "t", outcome: "done", ...extra });
const files = (given: Partial<Record<AgentId, ThreadFile["turns"]>>) =>
	Object.fromEntries((["drafter", "clio", "editor", "skeptic"] as const).map((id) => [id, { conversation: null, turns: given[id] ?? [] }])) as unknown as Record<AgentId, ThreadFile>;

describe("the thread", () => {
	it("joins the files by round, with a retry in its failed turn's place (REQ-41)", () => {
		const rounds = joinThreads(
			files({
				clio: [user("1", "a"), line("1", "b", { outcome: "error" }), user("2", "c"), line("2", "d"), line("1", "e", { text: "again" })],
				skeptic: [user("1", "a")],
			}),
		);
		expect(rounds.map((r) => [r.id, r.asked])).toEqual([["1", ["clio", "skeptic"]], ["2", ["clio"]]]);
		expect(rounds[0]!.replies).toMatchObject({ clio: { text: "again", agent: "clio" } });
		expect(rounds[0]!.replies.skeptic).toBeUndefined();
	});

	it("takes the newest finished proposal for each field", () => {
		const rounds = joinThreads(
			files({ clio: [user("1", "a"), line("1", "b", { proposals: { title: ["Old"] } }), user("2", "c"), line("2", "d", { proposals: { title: ["New"] } }), user("3", "e"), line("3", "f", { outcome: "stopped" })] }),
		);
		expect(latestProposals(rounds)).toMatchObject({ title: { agent: "clio", texts: ["New"] } });
	});

	it("offers only the latest Drafter turn, once", () => {
		const stopped = line("1", "b", { outcome: "stopped" });
		expect(keepable([stopped])).toBe(stopped);
		for (const turns of [[stopped, line("2", "c")], [{ ...stopped, kept: true as const }], [{ ...stopped, text: " " }], []]) expect(keepable(turns)).toBeNull();
	});

	it("reads only an agent's own fields out of its proposal", () => {
		expect(splitProposals("clio", 'Hi\n<proposal>{"titles": ["A ", "A", "B", 3, "C", "D"], "point": "x"}</proposal>')).toEqual({ reply: "Hi", proposals: { title: ["A", "B", "C"] } });
		expect(splitProposals("skeptic", '<proposal>{"point": "P", "audience": ""}</proposal>')).toEqual({ reply: "", proposals: { point: ["P"] } });
		expect(splitProposals("clio", "Hi\n<proposal>{oops</proposal>")).toEqual({ reply: "Hi\n<proposal>{oops</proposal>" });
		expect(splitProposals("clio", 'Hi\n<proposal>{"ti')).toEqual({ reply: "Hi" });
	});
});

describe("versions", () => {
	it("reads them from the Drafter's commits only, under any slug", () => {
		const c = (subject: string, author = "agent", agent = "drafter") => ({ sha: subject, at: "x", author, agent, subject });
		const versions = versionsInGit([c(versionSubject(3, "new", null)), c("Save new", "human", ""), c("Draft v9 of new: x", "agent", "duet"), c(versionSubject(2, "old", "Cut: half")), c("Draft v1 of old: First draft")]);
		expect(versions.map((v) => [v.n, v.note])).toEqual([[1, "First draft"], [2, "Cut: half"], [3, "Stopped"]]);
	});

	it("takes the body out of a reply, without front matter or a title", () => {
		expect(draftBody("---\ntitle: X\n---\n\n# X\n\nText.\n\n## Part\n\n<!-- change: A  b -->")).toEqual({ body: "Text.\n\n## Part", note: "A b" });
		expect(draftBody("## Part\r\n\r\nText\n")).toEqual({ body: "## Part\n\nText" });
		expect(draftBody("---\n\nA rule first.")).toEqual({ body: "---\n\nA rule first." });
		for (const text of ["#", "# A tit", "-", "---", "---\ntit", "---\ntitle: X\nsta", "---\ntitle: X\n---\n# X"]) expect([text, draftBody(text, { partial: true }).body]).toEqual([text, ""]);
		expect(draftBody("# X\n\nTex", { partial: true }).body).toBe("Tex");
		expect(cleanNote(`a\u0000\nb ${"x".repeat(200)}`)).toMatch(/^a b x{115}…$/);
	});
});

describe("Shape's fields (REQ-36.4, REQ-36.5)", () => {
	const seed = "---\nstage: growing\ntitle:\npoint:\naudience:\n---\n\nSeed.\n";
	const post = "---\ntitle: T # mine\nstage: ready\npoint: P\n---\n\nBody.\n";

	it("waits in the seed until there's a title, then makes post.md with all of them", () => {
		const waiting = withFields({ "seed.md": seed }, { point: "The  point " });
		expect(waiting).toEqual({ "seed.md": seed.replace("point:", "point: The point") });
		expect(withFields(waiting, { title: "A: b" })).toEqual({ "post.md": '---\ntitle: "A: b"\nstage: growing\npoint: The point\n---\n' });
		expect(newPost({ "seed.md": seed })).toBeNull();
	});

	it("changes only the fields that differ in post.md, and never empties its title", () => {
		const files = { "post.md": post, "seed.md": seed };
		expect(fieldsOf(files)).toEqual({ title: "T", point: "P", audience: "" });
		expect(withFields(files, { title: "T", point: " P", audience: "" })).toEqual({});
		expect(withFields(files, { title: "" })).toEqual({});
		expect(withFields(files, { title: "", point: "", audience: "A" })).toEqual({ "post.md": post.replace("point: P\n", 'point: ""\naudience: A\n') });
	});
});
