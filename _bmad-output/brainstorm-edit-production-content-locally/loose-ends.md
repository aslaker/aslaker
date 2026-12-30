# Loose ends: after the "remove EmDash" decision

From `ideas.md` (decisions on lines 83-87). Direction A: take EmDash off adamslaker.dev and build a standalone Writing Studio backed by git.

## 1. Close PR #86 (dev:prod) unmerged

- [ ] Close it with this comment, then delete branch `claude/project-thread-9h1q3o` (`gh pr close 86 --delete-branch`):

> Closing without merging. I've decided to take EmDash off adamslaker.dev. Posts will be Markdown files in the repo, and a standalone Writing Studio will edit them locally and open PRs. With no production database left to reach, `dev:prod` and the localhost sign-in problem it hit no longer matter. EmDash worked well as a CMS. It just isn't the right fit for a one-person site I can redeploy in a minute.

## 2. Close PR #90 (studio production target)

- [ ] Close it with this comment, then delete the remote branch `claude/studio-production-target` (the local branch is checked out in this worktree, so delete it after the cleanup in step 5):

> Closing without merging. adamslaker.dev is moving off EmDash, so the studio won't have an EmDash target to choose between. It will read and write post files in the repo and open a PR for each post. I'm rebuilding three parts of this PR in the new studio: always showing where saves go, the drafts list, and opening PRs with `gh`. Part B, editing production posts live, is dropped as well.

- [ ] Carry these into the new studio by hand. Paths are on this branch unless marked **main**.

**Target display**
- Where it lives today: `TargetLabel` and `targetLabelText` in `plugins/writing-studio/src/admin/StudioPage.tsx` (around lines 2252-2304). The focus and visibility refresh is the effect at around line 308-342 of the same file. `getTarget` is in `src/admin/api.ts`. `GET /target` is in the `route` function of `src/server/middleware.ts`. `resolveTarget`, `targetInfo` and `isProblem` are in `src/server/target.ts`.
- Keep: a badge that is always on screen, says where a save goes, says "not set up" with the reason, and refreshes when the window regains focus. In the new studio it would show the branch, the PR state or the post folder (for example "blog/<slug>, draft PR #NN"), or the reason it can't save (not on a `blog/` branch, or gh not logged in).
- No longer needed: the production and local kinds, `WRITING_STUDIO_TARGET` and the `npm run dev:local` script, `EMDASH_URL`, `EMDASH_TOKEN` and `EMDASH_LOCAL_TOKEN`, the `BAD_MODE`, `NO_URL`, `BAD_URL` and `NO_TOKEN` messages, and `target.test.ts`.

**Drafts tab**
- Where it lives today: `listEmDashDrafts` and `editorHref` in `src/server/emdash-drafts.ts`, the `emdashDrafts` handler (`GET /emdash-drafts`) in `middleware.ts`, `getEmDashDrafts` in `api.ts`, and `draftRows = [...fileDrafts, ...emdashDrafts]` in `StudioPage.tsx` (around line 751). `getDrafts` and `GET /drafts` on **main** read `blog-drafts/`, which is closer to the new design.
- Keep: the row shape (title, slug, updatedAt, href), the inline load error, and the rule that the browser never holds a token. That rule matters again for the R2 upload token in `.dev.vars`.
- No longer needed: the whole EmDash REST read (bearer token, `status=draft` filter, `content:read_drafts`, editor links, the 50-draft limit). The new list just reads the `posts/` folders and their `stage`.

**PR opening with gh**
- This is already on **main** from PR #89, not from #90: `openDraftPr`, `prBody` and `defaultRun` in `src/server/pr.ts`, `recordDraftPr` and `retryPr` in `middleware.ts`, and `StepList` and `HandedOffFooter` in `StudioPage.tsx`. #90 only changed `handOff` so that `emdashUrl` is passed to the PR step for production only (`base`, around `middleware.ts:529`).
- Keep: the `blog/` branch check, the `gh auth status` check, no-prompt git and gh (`GIT_TERMINAL_PROMPT=0`, `GH_PROMPT_DISABLED=1`), finding an existing open PR, results that never throw, step-by-step progress, and Retry.
- Change: the PR opens as a draft on the first save, not after a hand-off. Commits are limited to `posts/<slug>/` (`git commit -- <path>`) and carry `Studio-Author`, `Studio-Step` and `Studio-Agent` trailers. Pushes happen on a step change or an explicit Sync.
- No longer needed: `emdashUrl`, `postId` and the editor link in `prBody`, the paths to `blog-drafts/` and the garden file, and the "PR not opened, hand-off kept" split.

## 3. Drop part B from deferred-work.md

- [ ] Part B has no heading. It is the only entry in `_bmad-output/deferred-work.md`, and that file exists only on PR #90's branch (main's ledger is `_bmad-output/epic-writing-studio/deferred-work.md`, and it has no part B). Closing #90 drops it from main. If you keep the file anywhere, mark this entry dropped:

  > `summary: The Writing Studio lists, opens, edits and saves existing posts in its target EmDash (production by default), live through the REST API.`

  Replacement note: `status: dropped 2026-12-26: EmDash is leaving adamslaker.dev; the new studio edits repo post files directly (brainstorm-edit-production-content-locally/ideas.md).`

## 4. Park the EmDash demo-site lab

- [ ] Add one line to the "Won't" list of the plan for the EmDash removal, or the epic, when it's written: "EmDash lab on a demo client site, parked until the first $49 LocalTech Labs client". Until then, `ideas.md` line 87 is the only record.

## 5. Other things that go stale (from grep)

- [ ] **Untracked files in this worktree.** `_bmad-output/brainstorm-brief-emdash-editing.md` and this `brainstorm-edit-production-content-locally/` folder are not committed, and `_bmad/custom/bmad-agent-ux-designer.toml` (needed for the slice 2 Sally session) isn't either. Commit them to main or copy them out before you remove this worktree. Also discard the generated change to `emdash-env.d.ts`.
- [ ] **The brief describes both PRs as "open draft"** (`brainstorm-brief-emdash-editing.md` lines 9-11 and 28). That's fine as history, but add a line pointing to `ideas.md` for the outcome.
- [ ] **`_bmad-output/plan-studio-production-target.md`** names #86 and part B (lines 29, 45 and 46). It exists only on #90's branch and goes away when that branch is deleted. Nothing to do.
- [ ] **Your `.dev.vars` and `~/.config/adamslaker.dev/dev.vars`.** If you followed #90's "after merging" note, set `EMDASH_URL=https://adamslaker.dev`, `EMDASH_TOKEN` (production) and `EMDASH_LOCAL_TOKEN`, undo it. On main, setting `EMDASH_URL` sends studio hand-offs to production. Revoke any production EmDash token you created for #86 or #90.
- [ ] **Goes stale in slice 3, when EmDash is removed:** main's `CLAUDE.md` line 46 (the studio's EmDash hand-off), the CLAUDE.md lines on EmDash (D1, R2, cron, `live.config.ts`, `blog.ts`, `seed/seed.json`, dev-bypass), the `start-writing` and `finish-writing` skills (local EmDash, hand-off), `update-site-data` ("Blog posts ... live in EmDash"), `docs/plans/2026-12-07-emdash-blog.md`, `docs/plans/2026-12-15-writing-studio.md`, and DW-2 in `_bmad-output/epic-writing-studio/deferred-work.md` (a long post cut short during the EmDash hand-off), which will no longer apply.
