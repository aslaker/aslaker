---
title: 'Publish seam fix and a Restore that never unpublishes'
type: bugfix
ticket: ''
created: '2027-01-01'
status: built
baseline_revision: '3bf8097578c0a100e88dd84c784df9378ae07d99'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/epic-git-backed-writing-studio/epic-git-backed-writing-studio-retrospective.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - plugins/writing-studio/src/server/adr-publish-checks-the-post.md
  - plugins/writing-studio/src/server/adr-publish-progress-from-facts.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-10, REQ-14, REQ-19, REQ-27, REQ-59, REQ-72, REQ-73, REQ-74; INV-1, INV-2, INV-5. Retrospective action items 1 and 2 (findings R1, R2, R3, R7, R4/S12).

**Problem:** After Publish marks the PR ready, a later save stays local behind a "ready" badge (R1). A later step change pushes edits the preflight never saw into the auto-merging PR (R2). A save can land between the Publish commit and its push (R7). A second Publish can stamp `updatedAt` on a post that was never live (R3). Separately, Restore brings back an old `stage` and can take a live post off the site (R4).

**Approach:** Any commit after the Publish commit puts a ready PR back to draft, and the badge shows it as unpushed. Nothing pushes into a ready PR except Publish's own push. Saves and the idle commit wait while a publish runs. A re-publish keeps `publishedAt`. Restore keeps the current `stage`, `publishedAt` and `updatedAt`.

**Success signal:** The new tests below fail on the baseline and pass after the change. `npx vitest run plugins/writing-studio` is green.

**Decisions (Adam, 2027-01-01):**
- After Publish, any new commit turns the PR back to draft and shows "unpushed". Adam publishes again, which runs the preflight again.
- Restore keeps the current `stage`, `publishedAt` and `updatedAt`, and brings back the rest of the old version.
- Re-publish: when `publishedAt` is already set, keep it. Add `updatedAt` only when the local `origin/main` has the post with `stage: published`. The studio never fetches.

## Boundaries & Constraints

**Always:** INV-1 (commits touch only `posts/<slug>/`), INV-2 (every commit keeps its trailers), INV-5 (no amend, reset or force-push). The one new command is `gh pr ready <n> --undo`, added to the allowlist with that exact shape. `gh pr merge` stays refused. Tests use `git-fixtures.ts` with the `gh` stub and never reach GitHub.

**Never:**
- No `git fetch`.
- No change to the agent-turn slots beyond refusing a save or idle commit during a publish.
- No change to `codex-launch.ts` or `codex.ts`, because that would disconnect Codex.
- No refactor of the duplicated helpers. Retro item 7 is a separate refactor story.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-19 / R1 | Save after Publish | PR ready and up to date, Adam saves | The commit stays local, the PR goes back to draft (`gh pr ready N --undo`), and the badge reads `draft PR #N · 1 unpushed` | If the undo fails, the badge shows `PR #N ready · 1 unpushed` as a warning and the PR error |
| REQ-10 / R2 | Step change after Publish | PR ready, Adam moves Finish → Revise with a saved edit | The PR goes back to draft before any push, and the push then goes to the draft PR | If the undo fails, nothing is pushed and the push error names the undo |
| REQ-20 / R2 | Sync while the PR is ready and a new commit exists | undo not yet done | The undo runs first, then the push | Same as the row above |
| REQ-73 / R7 | Idle commit or ⌘S while Publish runs | the publish slot is held | ⌘S answers 409 `busy` ("The post is being published"). The idle commit waits and tries again after the publish. The edits stay in the buffer | — |
| REQ-74 / R7 | A post commit lands after the Publish commit but before Mark ready | the newest post commit isn't `Publish <slug>` | The ready row fails with "A change landed after the publish commit. Publish again." and the PR stays a draft | Retry publishes again |
| REQ-73 / R3 | Publish again after a failed push plus a save | `stage: published`, `publishedAt` set, not published on `origin/main` | `publishedAt` is kept and no `updatedAt` is added | — |
| REQ-73 | Re-publish a live post | `origin/main` has the post published | `publishedAt` is kept and `updatedAt` is set to now | — |
| REQ-59 / REQ-14 | Restore an unpublished version of a live post | now `stage: published` and `publishedAt` X; the version has `stage: draft` and no date | The text and other fields come from the version, while `stage: published` and `publishedAt` X stay | — |

</frozen-after-approval>

## Code Map

- `plugins/writing-studio/src/server/git.ts`:
  - `RULES.gh["pr ready"]` (~:93): allow the `--undo` flag.
  - `GitPort`: add `markDraft(pr)` beside `markReady` (~:661). It uses the same `queue`, `remember(branch, {...pr, state: "draft"})` and `ghError`.
  - Add `mainHead()`: `rev-parse --verify --quiet origin/main` returns the sha, or null when the ref is missing. It is the same shape as `head()` at :446.
- `plugins/writing-studio/src/server/git.test.ts:96`: the refusal case `pr ready 97 --undo` becomes an allowed case. Keep the `pr ready 97 98` and `blog/b` refusals.
- `plugins/writing-studio/src/server/git-fixtures.ts:65`: in the stub's `pr ready`, `--undo` sets `isDraft = true`.
- `plugins/writing-studio/src/server/saver.ts`:
  - `createSaver` (:154) takes optional `slots?: Slots`.
  - `afterCommit` (:286): `pushStep` is decided inside the job, after `lookUp()`, with a demotion first.
  - `run()` (:235): before `git.push()`, demote a ready PR unless the newest post commit is `Publish <slug>`.
  - `record()` (:352): after a non-Publish commit with a sha, queue the demotion.
  - `save` (:643): refuse while `slots.of(slug)?.kind === "publish"`.
  - `idleCommit` (:585): while publishing, `arm(slug)` again.
  - `restore` (:475): keep the current publish fields.
  - `publishedFile` (:754) and `publishCommit` (:424): the liveness flag.
  - `newestCommit` is in `post-files.ts`.
- `plugins/writing-studio/src/server/publish.ts`: `markReady(slug)` (:87). Before `saver.markReady(pr)`, the newest post commit has to be `Publish <slug>`, or it returns the failure.
- `plugins/writing-studio/src/server/middleware.ts:174-176`: create `slots` before `saver` and pass it in.
- `plugins/writing-studio/src/shared/badge.ts:185-190`: check `unpushed` before `pr-ready`. A ready PR with unpushed commits reads `${branch} · PR #N ready · k unpushed` (warning).
- `plugins/writing-studio/src/shared/front-matter.ts`: `parseFrontMatter`, `field`, `setFrontMatterField` and `deleteFrontMatterField` already exist. Reuse them.
- `plugins/writing-studio/src/app/History.tsx:213-214,249,257-261`: remove `stage`, `unpublishes`, the warning `<p>` and `${id}-stage` from `aria-describedby`. Keep `stageIn` if something else uses it, and delete it otherwise.
- Tests beside each: `saver.test.ts`, `publish.test.ts`, `shared/badge.test.ts`, `app/StudioApp.test.tsx:1743` (the warning assertion goes, and a kept-stage assertion replaces it).

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/src/server/git-fixtures.ts`, `git.ts`, `git.test.ts` -- add `--undo` to the stub and the allowlist, plus `markDraft` and `mainHead`, with the test case moved to allowed -- the one new command, in its exact shape
- [x] `plugins/writing-studio/src/server/saver.test.ts`, `publish.test.ts` -- write the failing tests first: save after publish, step after publish, Sync after publish, idle commit during publish, ⌘S during publish, a commit before Mark ready, retry after a failed push (dates), re-publish live (`updatedAt`), and restore keeping the stage -- prove each bug on the baseline
- [x] `plugins/writing-studio/src/server/saver.ts` -- add a `demote()` helper in the publish queue, the push guard in `run()`/`afterCommit`, the slot checks, `publishedFile(file, now, live)`, and the restore field carry-over -- fixes R1, R2, R3, R7 and R4
- [x] `plugins/writing-studio/src/server/publish.ts` -- add the newest-commit check before Mark ready -- R7's second half
- [x] `plugins/writing-studio/src/server/middleware.ts` -- pass `slots` to the saver
- [x] `plugins/writing-studio/src/shared/badge.ts`, `badge.test.ts` -- change the order and add the ready+unpushed text -- R1
- [x] `plugins/writing-studio/src/app/History.tsx`, `StudioApp.test.tsx` -- remove the unpublish warning, and assert the restore keeps the stage

**Acceptance Criteria:**
- REQ-27: The save badge shall show one state. A branch with unpushed commits shall never show `pr-ready`.
- INV-5: The allowlist shall still refuse `gh pr merge` and every history rewrite.
- `npx vitest run plugins/writing-studio` shall pass, and so shall `npm run check`.

## Implementation Notes

- **A publish again with nothing to change.** With the dating rule, a publish again of a post that never went live (R3) writes the same `post.md`, so there's no Publish commit to make (the studio never makes an empty one). Without a fix, the commit row, the ready check and the progress rows would never count it. `publish.ts` now remembers, per post and in memory, the newest commit a publish checked when its commit had nothing to change (`checked`), and `isPublished()` accepts that commit as well as a `Publish <slug>` subject. A restart forgets it: the rows go empty, and Publish again is harmless.
- **The undo error is kept apart from `prError`.** `lookUp()` clears `prError` on every good answer (focus, afterCommit), so a failed undo would vanish from the badge. The saver keeps it in `undoError`, sends `prError ?? undoError` in `GitState`, and drops it once the PR is no longer ready or the branch changes. Retry runs `demote()` again after its lookup.
- **`afterCommit` demotes after its `lookUp()`** for saves too, not only before a push, so a save after a dev-server restart (no cached PR at commit time) still puts the ready PR back to draft.
- **The ready check sits after the PR is found or opened**, so a commit that lands before Mark ready leaves a draft PR, and the ready row shows `LANDED` instead of the push row `rowsNow()` would pick from the unpushed commit.
- **Badge.** The ready-and-unpushed state reuses the `unpushed` id (the 13 states stay 13). With a PR error it carries the reason and `retry: true`.
- The unused `.ws-selected-note--warning` rule went from `studio.css` with the warning. `PUBLISHING` is exported from `slots.ts` so the save's 409 uses the slot's own text.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick lens, 2027-01-01)

Verdicts: 1 medium, 4 low, 2 rejected (1 false, 1 low not worth fixing).

| # | Finding | Verdict | Route | Evidence / action |
| --- | --- | --- | --- | --- |
| 1 | After a Publish with nothing to change, `demote()` puts the ready PR back to draft on Sync, Retry or a step change with nothing to commit, because `checked` is invisible to the saver | medium | patch | `saver.ts demote()` checks only the subject of the newest commit. A PR that has every commit has nothing to protect, so `demote()` now requires `unpushed > 0`. This also rules out the misleading badge with `unpushed === 0`. Test added. |
| 2 | The `checked` map and the LANDED row are memory-only, against `adr-publish-progress-from-facts.md` | low | patch | The rows go empty after a restart (`progress()` → `isCommitted` false), and the next Publish is harmless. The ADR now states this exception. |
| 3 | A failed undo never retries on its own (REQ-23) | low | patch | `canAutoRetry` accepted only `push-failed`/`pr-not-opened`. It now also accepts the `unpushed` state when `retry` is set. |
| 4 | When the undo fails because gh is logged out, the badge offers no `gh auth login` | low | patch | The new branch in `badge.ts` dropped `login`. It now adds `fix: "gh auth login"`, as `pr-not-opened` does. |
| 5 | EXPERIENCE.md's badge table doesn't list `PR #97 ready · k unpushed` (REQ-27) | low | patch | Added as a variant of the Unpushed row. |
| 6a | `saver.test.ts` isn't touched | false | reject | The new cases are in `publish.test.ts`, and they drive the saver through the real routes. The plan names either file. |
| 6b | No test restarts the saver before a save against a ready PR | low | patch | This is the path the implementation notes call out. Test added. |
| 6c | The live re-publish test passes on the baseline | low | reject | It guards a behavior that didn't change. The not-live case proves the new branch. |

## Design Notes

**Demotion.** One helper in the publish queue, used after every non-Publish commit and before any push:

```ts
async function demote(): Promise<PublishError | null> {
  const { pr } = await git.state();           // the last lookup's PR
  if (pr?.state !== "ready") return null;
  const slug = (await git.state()).worktreePost;
  if (slug && (await newestCommit(root, slug, git))?.subject === publishSubject(slug)) return null;
  const r = await git.markDraft(pr);
  return "error" in r ? (prError = r.error) : null;
}
```

`record()` queues it with `void publish(async () => { await demote(); await emitState(); })`. It never awaits the queue inside `git.exclusive`. `run()` calls `demote()` before pushing. On an error it sets `pushError` to "Couldn't turn PR #N back to draft: …" and skips the push. It relies on the cached PR, because `afterCommit` and focus already look it up. After a restart, `afterCommit`'s `lookUp()` runs before its push, and `run()` demotes then.

**Dating.** `publishedFile(file, now, live)`:
- When the stage is published and `publishedAt` is set: if `live`, set `updatedAt` to now, and otherwise return the file unchanged.
- Otherwise, keep today's first-publish branch.

`live` is true when `mainHead()` is non-null and `show(mainHead, posts/<slug>/post.md)` parses to `stage: published`. A parse failure counts as not live.

**Restore.** For each file the version has, when the current file of the same name exists, copy `stage`, `publishedAt` and `updatedAt` from the current text onto the version's text. Set a field when the current file has it, and delete it when the current file doesn't. Use `field`/`setFrontMatterField`/`deleteFrontMatterField`. A front matter that doesn't parse is copied as the version has it.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio` -- expected: all pass, including the new cases
- `npm run check` -- expected: 0 errors

**Manual checks:**
- Run `git diff` on `git.ts` RULES: the only loosened rule is `pr ready` plus `--undo`.
