---
title: 'The Writing Studio opens the first-draft PR after a successful hand-off'
type: feature
ticket: ''
created: '2026-12-20'
status: built
baseline_revision: '49a80c5cbfe099328b6a81523f33a009dd049e06'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/epic-writing-studio/plan-production-handoff.md
  - .claude/skills/finish-writing/SKILL.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** After "Create EmDash draft", Adam still has to run `/finish-writing` by hand to commit the first draft and garden link and open the PR that puts the first draft on main.

**Approach:** When a hand-off succeeds (fresh or recovered), the middleware commits exactly `blog-drafts/<post-slug>.md` and `digital-garden/<garden>.md` on the current `blog/<slug>` branch as `blog: first draft of "<title>"`, runs `git push -u origin HEAD`, and opens the PR into main with `gh pr create` (title and body as in `/finish-writing` step 5), or links an open PR for the branch. Failures never undo the hand-off: the footer shows "PR not opened: <reason>" with Retry. The PR URL or failure is recorded on the session's handoff. Also: `blog-capture.yml` runs daily.

**Success signal:** a hand-off on a `blog/` branch ends with the footer linking the PR, with no `/finish-writing` run; with git and gh stubbed, tests show the exact commands, including that only the two paths are staged.

## Boundaries & Constraints

**Always:**
- Stage and commit only the two paths, by explicit pathspec (`git add -- <a> <b>`, `git commit --only -m … -- <a> <b>`). Never `-A`, `.` or globs. Never `.dev.vars`, `.studio/`, `.wrangler/`, `.env*`.
- git and gh run through an injectable `run` option on `createStudioMiddleware` (default: `execFile`, no shell, cwd = repo root, prompts disabled). Tests stub it.
- A PR failure leaves the hand-off lock, first-draft file and garden link exactly as written, and the hand-off still answers 200.
- No `.dev.vars` value goes into a commit, log, error or PR body.
- Existing hand-off behaviour (lookup, recovery, INV-2/3/4 from the prior plan) is unchanged.

**Never:**
- No real push or PR in verification.
- No merge, approve or ready-marking; auto-merge does that.
- No PR step for sessions handed off before this change unless Retry is clicked (they show no PR line).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| PR-1 | Fresh hand-off on `blog/x` | gh logged in, no open PR | add/commit the two paths, push, `gh pr create --base main`; `handoff.pr = {url, at}`; footer links it | — |
| PR-2 | Recovered hand-off | lookup finished it | same as PR-1 | — |
| PR-3 | PR already open | `gh pr list --head <branch>` returns a URL | commit and push, no `gh pr create`; record that URL | — |
| PR-4 | Not on `blog/` | branch `main` or detached | nothing staged; `pr.error` "not on a blog/ branch (on main)" | hand-off still 200 |
| PR-5 | gh not logged in | `gh auth status` fails | nothing staged; error says to run `gh auth login` | hand-off still 200 |
| PR-6 | Nothing to commit | both paths match HEAD and no branch commit since origin/main touches them | error "nothing to commit" | hand-off still 200 |
| PR-7 | Retry after push failure | paths committed earlier on this branch | skip commit, push, open PR | — |
| PR-8 | push / gh fails, git or gh missing | non-zero exit or ENOENT | short reason from stderr's last line | hand-off still 200 |
| PR-9 | Retry | `POST /sessions/:slug/pr` | runs the steps again, records result; already has `pr.url` → answers as-is; no handoff → 409; busy → 409 | — |

</frozen-after-approval>

## Code Map

- `plugins/writing-studio/src/server/middleware.ts` -- `createStudioMiddleware` (~219) takes `fetch`; add `run?: Runner`. `handOff` → `finish(post, recovered)` (~448): after `linkGardenPost`, call `openDraftPr` and record it with `updateSession` before `sendJson`. Add route `pr` to the session regex (~612) and a `retryPr` handler using the `running` slot (`Slot.kind` gains `"pr"`). Title on retry from `gardenTitle(root, garden)`.
- New `plugins/writing-studio/src/server/pr.ts` -- `Runner`, `defaultRun` (`node:child_process` `execFile`, env `GIT_TERMINAL_PROMPT=0`, `GH_PROMPT_DISABLED=1`), `prBody`, `openDraftPr({ root, run, title, firstDraft, garden, emdashUrl, postId })` → `{ url, existing? } | { error }`, never throws.
- `plugins/writing-studio/src/server/types.ts:131` `Handoff` -- add `pr?: { url: string; existing?: true; at: string } | { error: string; at: string }`.
- `plugins/writing-studio/src/admin/api.ts:91` -- add `retryPr(slug)`.
- `plugins/writing-studio/src/admin/StudioPage.tsx:1409` `HandedOffFooter` -- PR link, or "PR not opened: <reason>" + Retry button (busy state, error alert); wire from the page with a handler that updates the session.
- Tests: `server/pr.test.ts` (new, stub runner); `server/middleware.test.ts` hand-off describe (~729): `setup` passes a stub runner whose default script succeeds on `blog/<slug>`; assert `handoff.pr`; `admin/StudioPage.test.tsx` footer.
- `server/test-fixtures.ts` -- add `fakeGit()` runner stub recording calls, scripted per command.
- Docs: `.claude/skills/finish-writing/SKILL.md` (studio PR detection), `.claude/skills/start-writing/SKILL.md:48,54`, `CLAUDE.md:46,87`, `docs/plans/2026-12-15-writing-studio.md` (Hand-off row :35, routes :91), `plugins/writing-studio/src/server/adr-agent-lockdown.md` if it lists what the middleware runs.
- Schedule: `.github/workflows/blog-capture.yml:10-12` cron `0 12 * * *`, comment; `blog-finals/README.md:3`, `.claude/skills/writing-style/README.md:98` say "every Monday".

## Tasks & Acceptance

**Execution:**
- [x] `server/types.ts` -- `Handoff.pr`.
- [x] `server/pr.ts` -- runner, body, `openDraftPr` -- PR-1..8.
- [x] `server/middleware.ts` -- `run` option, PR after `finish`, retry route -- PR-1..9.
- [x] `server/test-fixtures.ts`, `server/pr.test.ts`, `server/middleware.test.ts` -- every matrix row; assert the exact `git add`/`git commit` argv lists only the two paths.
- [x] `admin/api.ts`, `admin/StudioPage.tsx`, `admin/StudioPage.test.tsx` -- footer link / failure + Retry.
- [x] Docs and workflow per the Code Map.

**Acceptance Criteria:**
- WHEN a hand-off succeeds and the PR opens, the footer shall show "Opened PR" linking `handoff.pr.url`.
- WHEN the PR step fails, the footer shall show "PR not opened: <reason>" and a Retry button that calls the retry route.
- WHEN `/finish-writing` finds `handoff.pr.url`, it shall not open another first-draft PR and shall only ship remaining code fixes: pushed to the studio's PR, or in a fixes-only PR when that one has already merged.
- The capture workflow shall run every day at 12:00 UTC.

## Design Notes

Order in `openDraftPr`: `git rev-parse --abbrev-ref HEAD` (must start `blog/`) → `gh auth status --hostname github.com` → `git status --porcelain -- <a> <b>`; if changed: `git add -- <a> <b>` then `git commit --only -m <msg> -- <a> <b>`; if unchanged: `git rev-list --count origin/main..HEAD -- <a> <b>` > 0 or fail PR-6 → `git push -u origin HEAD` → `gh pr list --head <branch> --state open --json url --jq '.[0].url // ""'` → else `gh pr create --base main --head <branch> --title … --body …` (URL = last stdout line). `--only` keeps anything else Adam staged out of the commit.

Body (finish-writing step 5): first-draft path, garden idea path, editor link `<emdashUrl>/_emdash/admin/content/posts/<id>` or "The draft is only in the local EmDash.", a line that it was opened by the Writing Studio and code fixes are added to this PR by `/finish-writing`, then "Merging puts the first draft on main, so Voice Learner can compare it with the published post."

The PR step runs inside the hand-off request (the slot is still held), not tied to the client's abort signal.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio` -- expected: all pass.
- `npm run test:run` -- expected: all pass.
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: "check-no-studio: no Writing Studio code in dist/".

## Review Triage Log

Pass 1 (quick): high 0, medium 3, low 1 kept, low 1 rejected, false 0, maybe-false 0.

| # | Location | Finding | Verdict | Route | Evidence |
|---|----------|---------|---------|-------|----------|
| 1 | `.claude/skills/finish-writing/SKILL.md` steps 4-5 | Opens a fixes-only PR when the studio PR already merged, beyond the AC's "only commit and push" | low | patch (plan AC) | The user's intent says /finish-writing "only ships remaining code fixes"; after auto-merge a push alone ships nothing, so the AC (outside the frozen block) was narrower than the intent. AC reworded; skill unchanged. |
| 2 | `plugins/writing-studio/src/server/pr.ts` `prBody` | "Code fixes ship separately" contradicts /finish-writing pushing fixes to the same PR | low | patch | Skill step 4 pushes `fix:` commits to the branch; reworded. |
| 3 | `middleware.ts` `finish` / `HandedOffFooter` | If `updateSession` throws while recording the PR, the footer shows no PR line and no Retry | low | rejected | Needs a session-file write failure right after a successful one; fix adds a UI branch. A later Retry via gh pr list or /finish-writing still recovers the PR. |
| 4 | `.claude/skills/finish-writing/SKILL.md` step 2 `pr.error` | After a failed push the first draft is already committed, so "steps 4 and 5 as written" mislabels or empties the commit | medium | patch | `openDraftPr` commits before pushing (PR-7); the skill now skips the first-draft commit when it's on the branch. |
| 5 | `pr.ts` `gh auth status` | Any non-zero exit reported as "not logged in", stderr dropped | medium | patch | Bare `gh auth status` fails for any bad host; now `--hostname github.com` with stderr's last line. |
