// @vitest-environment node
import { describe, expect, it } from "vitest";

import { badgeState, canAutoRetry, cantSave, type BadgeId, type Blocked, type GitState, type Pr } from "./badge.ts";

const pr = (state: Pr["state"]): Pr => ({ number: 97, url: "u", state, head: "x" });
const git = (extra: Partial<GitState> = {}): GitState => ({
	unavailable: null,
	blocked: null,
	branch: "blog/a",
	worktreePost: "a",
	head: "x",
	unpushed: 0,
	dirty: false,
	lastPush: null,
	pr: pr("draft"),
	pushing: false,
	pushError: null,
	prError: null,
	buffered: false,
	...extra,
});
const onMain = { branch: "main", worktreePost: null };
const pushError = { reason: "rejected" };
const prError = { reason: "gh isn't logged in", login: true };

/** Each state's input also matches every rule below it, so the order is what's tested. */
const below = { pushing: true, pushError, prError, pr: pr("merged"), unpushed: 3 };
const cases: [BadgeId, Partial<GitState>, { slug?: string; unsaved?: boolean }, string, string][] = [
	["git-unavailable", { ...below, unavailable: "no git", blocked: "rebase", ...onMain }, { slug: "b", unsaved: true }, "danger", "Can't save · not a git worktree"],
	["blocked", { ...below, blocked: "rebase", ...onMain }, { slug: "b", unsaved: true }, "danger", "Can't save · rebase in progress"],
	["not-blog-branch", { ...below, ...onMain }, { slug: "b", unsaved: true }, "danger", "Read-only · on main, not blog/<slug>"],
	["wrong-post", below, { slug: "b", unsaved: true }, "danger", "Read-only · this worktree is for a"],
	["pushing", below, { slug: "a", unsaved: true }, "spinner", "blog/a · pushing…"],
	["push-failed", { ...below, pushing: false }, { slug: "a", unsaved: true }, "warning", "Saved locally · push failed"],
	["pr-not-opened", { ...below, pushing: false, pushError: null }, { unsaved: true }, "warning", "Saved locally · PR not opened (gh isn't logged in)"],
	["unsaved", { pr: pr("merged"), unpushed: 3 }, { unsaved: true }, "warning", "blog/a · unsaved changes"],
	["pr-merged", { pr: pr("merged"), unpushed: 3 }, {}, "secondary", "PR #97 merged · next save opens a new draft PR"],
	["no-pr", { pr: null, unpushed: 3 }, {}, "warning", "blog/a · no PR yet · opens on first save"],
	["unpushed", { pr: pr("ready"), unpushed: 3 }, {}, "warning", "blog/a · PR #97 ready · 3 unpushed"],
	["unpushed", { unpushed: 3 }, {}, "warning", "blog/a · draft PR #97 · 3 unpushed"],
	["pr-ready", { pr: pr("ready") }, {}, "secondary", "blog/a · PR #97 ready · auto-merge on"],
	["clean", {}, { slug: "a" }, "secondary", "blog/a · draft PR #97 · up to date"],
];

describe("badgeState (REQ-27)", () => {
	it("has 13 states", () => {
		expect(new Set(cases.map(([id]) => id)).size).toBe(13);
	});

	it.each(cases)("%s", (id, facts, { slug, unsaved = false }, dot, text) => {
		const badge = badgeState({ git: git(facts), slug, unsaved });
		expect(badge).toMatchObject({ id, dot, text });
		expect(badge.retry).toBe(["git-unavailable", "blocked", "push-failed", "pr-not-opened"].includes(id));
		expect(cantSave(badge)).toBe(["git-unavailable", "blocked"].includes(id));
		expect(canAutoRetry(badge)).toBe(["push-failed", "pr-not-opened"].includes(id));
		expect(canAutoRetry({ id, retry: true })).toBe(["push-failed", "pr-not-opened", "unpushed"].includes(id));
	});

	it("says offline, and another PR failure's own reason", () => {
		expect(badgeState({ git: git({ pushError: { reason: "x", offline: true } }), unsaved: false }).text).toBe("Offline · saved locally");
		expect(badgeState({ git: git({ prError: { reason: "HTTP 502" } }), unsaved: false })).toMatchObject({
			text: "Saved locally · PR not opened (HTTP 502)",
			reason: "HTTP 502",
		});
	});

	it("never shows pr-ready with unpushed commits, and shows why a ready PR couldn't go back to draft (REQ-19, REQ-27)", () => {
		expect(badgeState({ git: git({ pr: pr("ready"), unpushed: 1, prError: { reason: "GraphQL: no" } }), unsaved: false })).toEqual({
			id: "unpushed",
			text: "blog/a · PR #97 ready · 1 unpushed",
			dot: "warning",
			reason: "GraphQL: no",
			retry: true,
		});
		expect(badgeState({ git: git({ pr: pr("ready"), unpushed: 1, prError }), unsaved: false })).toMatchObject({ id: "unpushed", fix: "gh auth login", retry: true });
		expect(canAutoRetry(badgeState({ git: git({ pr: pr("ready"), unpushed: 1, prError }), unsaved: false }))).toBe(true);
		// Up to date, the PR error is about something else.
		expect(badgeState({ git: git({ pr: pr("ready"), prError: { reason: "HTTP 502" } }), unsaved: false }).id).toBe("pr-not-opened");
	});

	it.each([
		["merge-conflict", "merge conflict", "git status"],
		["merge", "merge in progress", "git merge --continue"],
		["cherry-pick", "cherry-pick in progress", "git cherry-pick --continue"],
		["revert", "revert in progress", "git revert --continue"],
		["detached", "detached HEAD", "git switch -"],
	] as [Blocked, string, string][])("names %s and a command for it", (blocked, text, fix) => {
		const badge = badgeState({ git: git({ blocked }), slug: "a", unsaved: false });
		expect(badge.text).toBe(`Can't save · ${text}`);
		expect(badge.fix).toBe(fix);
	});
});
