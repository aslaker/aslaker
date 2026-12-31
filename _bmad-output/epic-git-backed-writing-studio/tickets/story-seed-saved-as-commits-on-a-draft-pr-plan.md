---
title: 'ST-3: seed saved as commits on a draft PR'
type: feature
ticket: '3'
created: '2026-12-29'
status: done
baseline_revision: '229f43efcba1ff78042a67fb7ca96de56ebeadb0'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/epic-git-backed-writing-studio/tickets/story-seed-saved-as-commits-on-a-draft-pr.md
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/BadgeStates.dc.html
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Main.dc.html
  - plugins/writing-studio/src/server/pr.ts
  - plugins/writing-studio/src/server/middleware.ts
  - plugins/writing-studio/src/shared/garden.ts
  - src/lib/posts.ts
  - .github/workflows/auto-merge.yml
warnings: [oversized]
deferred:
  - summary: >-
      CLAUDE.md doesn't point to the /__studio route table or mention .studio/step/.
    evidence: |-
      ST-3 added seven routes and the step file. The routes are listed only in the
      comment above createStudioMiddleware(). The fix edits an agent-context file,
      so this build leaves it.
    location: >-
      CLAUDE.md, the plugins/writing-studio bullets
    severity: low
---

<intent-contract>

## Intent

**Traces:** REQ-09, REQ-10, REQ-12, REQ-14, REQ-15, REQ-16, REQ-17, REQ-18, REQ-19, REQ-20, REQ-21, REQ-22, REQ-23, REQ-24, REQ-25, REQ-26, REQ-27, REQ-28, REQ-30, REQ-31, REQ-32, REQ-33, REQ-34, REQ-35, REQ-81, REQ-85, REQ-95, REQ-96, REQ-97, INV-1, INV-2, INV-4, INV-5, INV-6, INV-7, OKR-2

**Problem:** `/studio` can only read. Adam can't edit this worktree's post, save it, open its PR or move it between steps.

**Approach:** Add a guarded git port, a server-side saver (save, step, buffer, idle commit, disk watcher), the 13-state badge and a lossless Markdown editor, so every edit lands as a labeled commit on a draft PR. ST-4 to ST-6 build on these pieces.

## Boundaries & Constraints

**Always:**
- INV-1: IF a studio commit would include a path outside this worktree's post folder, THEN the studio shall refuse the commit.
- INV-2: The studio shall add `Studio-Author` and `Studio-Step` trailers to every studio commit (and `Studio-Post`, REQ-96).
- INV-4: The studio shall write only this worktree's post.
- INV-5: The studio shall never amend, reset or force-push a commit.
- INV-6: The production build shall contain no studio code.
- INV-7: The studio shall keep every token and secret on its server. Git and gh messages sent to the page have URL credentials removed.
- Paths Adam staged by hand outside `posts/<slug>/` stay staged and out of every studio commit.
- A failure never loses Adam's text: it stays in the tab, and in the buffer when the post is known.

**Never:**
- `rebase`, `merge`, `gh pr merge`, an empty commit, or a rename of a post folder.
- Change `.github/workflows/auto-merge.yml`, or break the old EmDash studio page (ST-6, ref 6, removes it).
- Agent turns, Shape's title, point and audience fields, agent commits (ref 4). History contents, `show`, diff, restore (ref 5). Finish fields, preflight, image upload, Finish → Publish, `markReady`, `wrangler` in the allowlist (ref 6).
- Contact real GitHub from a test or a check: use a local bare remote and a `gh` stub.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-15, REQ-96, REQ-96.1, INV-2 | Save | Edit to `seed.md`, ⌘S or Save | One commit `Save <slug>` with `Studio-Author: human`, `Studio-Step: seed`, `Studio-Post: <slug>` | Commit fails: files go back to their old text, edits stay unsaved, the reason shows with Retry |
| INV-1 | Path scope | A file name outside the post folder; a symlinked folder or file; a hand-staged `README.md` | The first two refused before any write; `git diff-tree --name-only` lists only `posts/<slug>/`; `README.md` stays staged | Error names the path |
| INV-5, REQ-97 | Guard | `--amend`, `--force`, `-f`, `-fu`, `--force-with-lease[=…]`, `--force-if-includes`, abbreviations such as `--forc`, `+main`, `--mirror`, `--delete`, `:branch`, `rebase`, `merge`, `reset`, `gh pr merge`, a leading `-c` | Every call rejected before it runs | Throws |
| REQ-32, REQ-35 | Round trip | Open and save every `posts/*/post.md` and every fixture (CRLF, mixed endings, trailing spaces, no final newline, tables, HTML, footnotes, BOM) unchanged | Byte-identical, no commit; the editor shows no front matter | No error expected |
| REQ-19, REQ-19.1, REQ-19.2 | First save, second save | No open PR; then an open one | One push, one `gh pr create --draft`, badge `draft PR #n · up to date`; second save doesn't push | See REQ-21, REQ-22 |
| REQ-33 | After an early merge | PR merged, then a save | Push, then a new draft PR from the same branch, no rebase | No error expected |
| REQ-20 | Sync | Sync or ⌘⇧S | Push only | Push failed badge |
| REQ-21, REQ-21.1 | Push fails | On save, Sync or a step change | Commit kept; `Saved locally · push failed` + Retry; the new step stays | Offline: `Offline · saved locally` |
| REQ-22 | gh not logged in | `gh auth status` fails | Commit made; `Saved locally · PR not opened (gh isn't logged in)` + Retry, `gh auth login` to copy | gh missing or another failure gives its own reason |
| REQ-23 | Retry | `online` or window focus while Push failed or PR not opened | One retry per event, none while one is running | A failed retry leaves the badge as it was |
| REQ-24, REQ-24.1 | Blocked git | Rebase in progress, merge conflict, detached HEAD | Save, step and idle commit refused (409) with the reason; edits stay in the tab, still editable; Retry | Also for a merge without conflicts, a cherry-pick and a revert |
| REQ-25 | Outside git | Root isn't the top of a git worktree | `Can't save · not a git worktree`; posts still open read-only | Same when git isn't installed, with its reason in the popover |
| REQ-09, REQ-09.2, REQ-95, REQ-95.1 | Step with nothing to save | `stage: draft` post, Draft → Revise, reload, save | No commit; step file written; reload opens Revise; the next save carries `Studio-Step: revise` and the file is gone | `headSha` ≠ `HEAD`, or a file that doesn't parse: ignored |
| REQ-10, REQ-10.1, REQ-14 | Step change | Seed → Shape with an edit; a back move on a published post | One commit with `Studio-Step: shape` and `stage: growing`, then a push; the back move leaves `stage: published` | Push fails: REQ-21.1 |
| REQ-14.1 | Seed save | `stage: seed`, non-empty seed, a real edit | `stage: growing` in the same commit; with no edit, no commit | No error expected |
| REQ-12, REQ-12.1 | Gates | Seed has no text beyond headings | "Move to Shape →" disabled, gate inline and on the future step's tooltip | The server refuses the same move (409), and any forward move of more than one step |
| REQ-16, REQ-16.1 | Buffer | Type, wait 5 s, kill the tab, reopen | `.studio/buffer/<slug>.json` written; edits restored as unsaved | An unreadable buffer is ignored and kept |
| REQ-18, REQ-18.1 | Idle | Unchanged for 2 min; the disk changed first | Commit `Save <slug> (idle)`, no push, no PR; with a changed disk no commit | Sending the same content again doesn't restart the timer |
| REQ-17 | Leave | Unsaved edits; list link, Back, reload or close | Asks first; cancel stays on the post | No error expected |
| REQ-30, REQ-31, REQ-31.1 | Disk change | No unsaved edits; unsaved edits; a stale `base` | "Reloaded: the file changed outside the studio"; "Keep mine" / "Load theirs"; `409` | The studio's own writes raise neither |
| INV-4 | Wrong slug | `save`, `step` or `buffer` for another post | `403`, nothing written | No error expected |
| REQ-26, REQ-27, REQ-28 | Badge | Each of the 13 inputs; focus; a save or push ends | `badgeState()` returns exactly that state's text, first rule wins; refreshed each time; on the list too | "Checking git…" until the first answer |
| REQ-34 | Live post | `stage: published` | Banner "This post is live. Saving changes the live post once the PR merges." | No error expected |
| REQ-85, REQ-85.1 | Keyboard | ⌘S, ⌘⇧S, Esc; a badge change; a blocked state | Save, Sync, close and return focus; polite region; assertive region | ⌘S never opens the browser's save dialog |
| REQ-81 | No renames | Every route | Post folder names unchanged | No error expected |
| AD-11 | Working folder | `git check-ignore .studio/buffer/x` | Succeeds | No error expected |

</intent-contract>

## Code Map

- `plugins/writing-studio/src/server/git.ts` -- read side from ST-2: `gitRead`, `READ_COMMANDS`, `createGitReader` (`currentBranch`, `commits`), `postHistory`. Grow it into the port; one guard replaces `gitRead`. Its callers: `post-files.ts`, `middleware.ts`, `post-files.test.ts`.
- `plugins/writing-studio/src/server/pr.ts` -- `Runner`, `defaultRun` (no shell, prompts off, 120 s): reuse. `openDraftPr` serves the old page: leave it.
- `plugins/writing-studio/src/server/post-files.ts` -- `readPost`, `assertWritable` (403), `worktreePostOf`, `contentHash` (all three files), symlinks not read. Outside git it throws today; reads have to survive (REQ-25). The step comes from `stepFromCommits(history) ?? stepFromStage(stage)`; the step file goes in front.
- `plugins/writing-studio/src/server/middleware.ts` -- `route()` dispatches by path; reuse `readJson` (1 MB), `sendJson`, `sameOrigin`, and the SSE header pattern in `turn()`.
- `plugins/writing-studio/src/server/integration.mjs` -- creates the handler lazily; pass it `server.watcher`. Only `node:` imports at module scope. `integration.test.ts` stubs `updateConfig` and `injectRoute`.
- `plugins/writing-studio/src/shared/post.ts` -- `Step`, `STEPS`, `PostView`, `readOnlyText`, `relativeTime`. Browser-safe.
- `plugins/writing-studio/src/shared/garden.ts` -- `setFrontMatterField` (only way to write a field), `parseFrontMatter`.
- `plugins/writing-studio/src/server/files.ts` -- `StudioError`, `SLUG_RE`, `section()`.
- `plugins/writing-studio/src/app/parts.tsx` -- `Badge`, `BadgeInfo`, `Stepper`, `TopBar`, `History`, `useEscape`. `BadgeInfo` gives way to `BadgeState`. `Workspace.tsx` -- `Editor`, a read-only textarea. `hooks.ts` -- `linkTo`, `useOpenPost`: the leave guard hooks in here. `PostList.tsx` -- `badgeFor(rows)` goes; the badge comes from `/state`.
- `plugins/writing-studio/src/app/studio.css` -- `ws-` classes only, no Tailwind utility names.
- `node_modules/astro/dist/content/vite-plugin-content-virtual-mod.js:66` -- a content change sends every open page a `full-reload` with path `*`, so saving a published post would reload `/studio` and drop its state.
- `.claude/skills/start-writing/SKILL.md:64`, `CLAUDE.md` (the `src/app/` bullet) -- say the studio is read-only.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `package-lock.json` -- add the CodeMirror 6 packages used (`state`, `view`, `commands`, `language`, `lang-markdown`, `@lezer/highlight`) as devDependencies, one copy of each -- dev-only, like the Agent SDK.
- [x] `plugins/writing-studio/src/shared/badge.ts` (+ test) -- `GitState`, `BadgeState`, `badgeState()` in the architecture's rule order, with text, dot, fix command and whether Retry shows.
- [x] `plugins/writing-studio/src/shared/post.ts`, `shared/garden.ts` (+ tests) -- the stage rule, forward gates with their text, seed-is-empty, and splitting a file into its front part and editable text.
- [x] `plugins/writing-studio/src/server/git.ts` (+ test) -- the guard, the write queue, `state`, `commit`, `push`, `ensureDraftPr`.
- [x] `plugins/writing-studio/src/server/saver.ts` (+ test) -- save, step, buffer, idle timer, step file, Sync, Retry, disk-change check, events.
- [x] `plugins/writing-studio/src/server/post-files.ts` -- step file, buffer on `PostView`, reads outside git.
- [x] `plugins/writing-studio/src/server/middleware.ts`, `integration.mjs` (+ tests) -- `GET /state`, `GET /events`, `PUT /posts/:slug/buffer`, `POST /posts/:slug/save`, `POST /posts/:slug/step`, `POST /sync`, `POST /retry`; the watcher; pre-bundled editor packages.
- [x] `plugins/writing-studio/src/app/` (+ tests) -- the rich editor with toolbar, Source switch, word count and reading time; editing state; badge and popover; stepper and step footer; Save, Sync, shortcuts, banners, conflict prompt, leave guard.
- [x] End-to-end server test -- save → first push → draft PR → step change → push through the real port, a local bare remote and a `gh` stub that records its arguments.
- [x] `CLAUDE.md`, `.claude/skills/start-writing/SKILL.md` -- what `/studio` does now.

**Acceptance Criteria:**
- REQ-15: WHEN Adam edits this worktree's post in a browser and presses ⌘S, the studio shall commit the edit and show "Saved as <sha>".
- REQ-19: WHEN that is the branch's first save, the badge shall end at `blog/<slug> · draft PR #n · up to date`.
- REQ-30: WHEN the studio saves a published post, the `/studio` page shall not reload.
- OKR-2: Every non-merge commit the studio makes shall carry `Studio-Author`, as `npm run trailer-report` counts it.
- INV-6: WHEN `npm run build` completes, `check-no-studio` shall pass and `dist/` shall contain no CodeMirror code that the baseline build didn't have.
- REQ-01: The old studio's existing tests shall pass unchanged.

## Implementation Notes

- **Editor:** six CodeMirror packages as devDependencies, one copy of each. The build ships none of them; the CodeMirror chunk in `dist/` is EmDash's own.
- **Failed PR lookup:** when `gh` can't answer but the last known PR was open, a save doesn't push (REQ-19.2). With no known PR it pushes and tries to create one (AD-8).
- **Allowlist:** each command lists its exact options. AD-4 commands ST-3 doesn't use (`show`, `diff`, `fetch`, `pr view`, `pr ready`) aren't in it; ST-5 and ST-6 add theirs.
- **More blocked states:** a merge without conflicts, a cherry-pick and a revert also block saves.
- **Changed tests:** some ST-2 `/studio` tests follow the new behavior. The old EmDash studio's test files are untouched.
- **Found in the browser:** Astro's dev toolbar covered the step button, so it's hidden on `/studio`; the badge wraps, so a long branch name doesn't push History off screen.
- **During the review patches:** a save now also replaces or drops an older buffer, which could otherwise have come back as unsaved edits.
- **During the follow-up review:** Retry repeats a failed step change, a buffer comes back when a detached branch does, and the gh login check looks at the active account only.

## Plan Change Log

## Review Triage Log

### 2026-12-29 — Review pass
- verdicts: 51 findings — high 0, medium 14, low 28, false 9, maybe-false 0
- findings (Blind Hunter 17, Edge Case Hunter 8, Verification Gap 11, Intent Alignment 15, in that order):
  - `[low]` `[patch]` Saves wait for GitHub though a comment says they never do — a push does hold the one queue, as AD-10 and the plan ask; the comment was wrong and is corrected.
  - `[medium]` `[patch]` The leave prompt promises kept edits on a detached HEAD — the buffer answers 409 there. The prompt now says leaving loses them when the last buffer write failed.
  - `[medium]` `[patch]` The last buffer write can fail silently — a failed write is now retried every 5 seconds and remembered for the prompt. The browser's 64 KiB limit on a closing tab's request stays: only the last 5 seconds of a very long post are at risk.
  - `[low]` `[reject]` The closing flush skips the write order — a stale buffer can stay after leaving mid-save, but its text is already committed; waiting would break the flush on tab close.
  - `[low]` `[reject]` A ready PR's badge hides unpushed commits — the architecture's rule order and EXPERIENCE.md's text ask for this; the popover shows the count.
  - `[low]` `[reject]` "Auto-merge on" is never checked — the text is fixed by EXPERIENCE.md, and auto-merge.yml turns it on for every ready PR.
  - `[low]` `[reject]` After a reconnect the studio's own idle commit reads as an outside change — needs an idle commit in the short gap of a lost stream; the text is safe either way.
  - `[low]` `[reject]` Two tabs on one post overwrite each other's buffer — one user, and it needs unsaved edits in both; tab ids are more machinery than that is worth.
  - `[low]` `[reject]` The first badge waits for `gh pr list` — real on a hanging network, but editing and saving work meanwhile, and "Checking git…" is the specified cold state.
  - `[low]` `[patch]` The detached HEAD fix names the wrong branch or a literal `<slug>` — now `git switch -`.
  - `[low]` `[patch]` Failed reads show as failed saves, and "Saved as" shows after a failed read — reads now use a note, and "Saved as" waits for the new view.
  - `[low]` `[patch]` "Keep mine" during a save dismisses the prompt without saving — both buttons are disabled while busy.
  - `[low]` `[patch]` Simultaneous retries can each push, and the test depends on timing — they share one retry.
  - `[low]` `[reject]` The editor has no focus ring — the caret shows the focus, as in any text field.
  - `[low]` `[reject]` Toolbar arrow keys and dismissable tooltips — every action works by keyboard; EXPERIENCE.md sets a working baseline, not an audit.
  - `[medium]` `[patch]` Recovery paths have no tests — added, see the verification-gap rows.
  - `[low]` `[defer]` CLAUDE.md doesn't list the new routes or `.studio/step/` — a fix edits an agent-context file.
  - `[low]` `[patch]` Sync after a branch switch can skip its push and report ok — the branch is settled before anything is asked for; the new test fails without it.
  - `[low]` `[reject]` A leftover buffer found while on another branch never arms its timer — needs a server start on another branch; the edits still come back as unsaved.
  - `[medium]` `[patch]` A failed buffer write isn't retried — same entry as the silent buffer failure.
  - `[low]` `[reject]` 64 KiB limit on the closing request — see above: rare, and at most 5 seconds of text.
  - `[low]` `[patch]` "Not saved" stays up after a later commit — a commit that has the edits clears it.
  - `[low]` `[patch]` An older read can answer after a save and put old text back — reads now go through the write order.
  - `[low]` `[reject]` `GET /state` can hang with gh — same as the first-badge row.
  - `[low]` `[reject]` Six open tabs use up the browser's connections — one user, one post per worktree.
  - `[medium]` `[patch]` The final `state` event after a push is never asserted — test added for success and failure.
  - `[medium]` `[patch]` Nothing checks that the Vite plugin passes its watcher on — test added.
  - `[medium]` `[patch]` A save that loses to the idle commit is untested on the page — test added.
  - `[medium]` `[patch]` A failed idle commit is untested on both ends — tests added.
  - `[medium]` `[patch]` Stream reconnection is untested — test added.
  - `[medium]` `[patch]` The `pagehide` flush is untested — test added.
  - `[medium]` `[patch]` An open post whose `readOnly` changes is untested — tests added both ways.
  - `[low]` `[patch]` The badge's Retry is never clicked — tests added.
  - `[medium]` `[patch]` A failed push carrying over to another branch is untested — test added.
  - `[low]` `[patch]` "has no write route" is no longer true — renamed.
  - `[low]` `[patch]` The queue comment is wrong — same as the first row.
  - `[false]` `[reject]` The prose Verify walk gives no push at Seed → Shape — it does with an edit, as REQ-10 and the ticket's table say; REQ-95 asks for no commit without one. Seen live.
  - `[false]` `[reject]` The old studio path has no trailers — the ticket keeps the old page as it is until ST-6.
  - `[medium]` `[patch]` Edits aren't buffered on a detached HEAD — the post is unknown there, so they stay in the tab as REQ-24.1 asks; the false promise in the prompt is fixed (same entry).
  - `[low]` `[reject]` "PR not opened" can show before a save — none of the 13 states says "PR unknown"; this one gives the reason and the fix, and Retry then only looks again.
  - `[false]` `[reject]` More git states block saves than the ticket names — `git commit --only` fails in a merge or cherry-pick, so blocking is right.
  - `[false]` `[reject]` Forward movement stops early for a seed-only post — Shape's fields and the preflight belong to ST-4 and ST-6.
  - `[false]` `[reject]` No Source-mode fallback — it's for an editor that fails the round trip, and this one holds the file's own text.
  - `[low]` `[reject]` Browser and server tests never meet — the live run below joins them.
  - `[false]` `[reject]` The end-to-end test's pushed step is the back move — forward with an edit has its own test and was seen live.
  - `[medium]` `[patch]` The watcher and reload hooks are tested apart — watcher test added; both seen live.
  - `[low]` `[reject]` The 2-minute default isn't exercised — checked live, it landed 120 seconds after the last buffer write, with no push.
  - `[low]` `[patch]` Retry isn't clicked in a blocked state — test added.
  - `[false]` `[reject]` "No commit" is checked on one fixture only — every post and fixture gives identical bytes, and identical bytes give no commit.
  - `[false]` `[reject]` No test drives every route for renames — the guard refuses `git mv`, and no server code renames in `posts/`.
  - `[false]` `[reject]` Badge layout isn't tested — the spec's texts are asserted, and the layout was looked at in a browser.

### 2026-12-29 — Follow-up review pass
- verdicts: 54 findings — high 0, medium 15, low 28, false 11, maybe-false 0
- findings (Blind Hunter 14, Edge Case Hunter 14, Verification Gap 10, Intent Alignment 16, in that order):
  - `[low]` `[reject]` A ready PR's badge hides unpushed commits — carried: the architecture's rule order and EXPERIENCE.md's text ask for this; the popover shows the count.
  - `[low]` `[reject]` "Auto-merge on" is never checked — carried: the text is fixed by EXPERIENCE.md, and auto-merge.yml turns it on for every ready PR.
  - `[low]` `[reject]` A made commit can be reported as a failed save — true if deleting the step file or buffer, or the read after the commit, throws. That needs a disk error right after a commit that worked, and the fix is more guards.
  - `[medium]` `[patch]` Retry after a failed step change does a plain save — the page now remembers the failed step, and Retry makes that move again; test added.
  - `[false]` `[reject]` `git add -A` commits every file in the post folder — REQ-15 says to commit the post folder. Nothing outside it can get in (INV-1).
  - `[low]` `[reject]` The rollback can overwrite an outside edit — needs an outside write during a commit that then fails; the repo has no commit hooks to make that slow.
  - `[low]` `[reject]` Every save reads the whole log, which is capped at 4 MB — the log is 186 KB now, 5% of the cap. Caching is more machinery than that is worth.
  - `[medium]` `[patch]` gh trouble is reported as "gh isn't logged in" — another account's bad token did fail the check, and no PR opened. It now runs with `--active`; test added. A network failure there still says "not logged in", but only right after a push that worked, and Retry clears it.
  - `[low]` `[reject]` The first badge waits for GitHub — carried: editing and saving work meanwhile, and "Checking git…" is the specified cold state.
  - `[low]` `[reject]` Two tabs on one post overwrite each other's buffer — carried: one user, and it needs unsaved edits in both.
  - `[low]` `[reject]` The closing request has a 64 KiB limit — carried: rare, and at most 5 seconds of text.
  - `[false]` `[reject]` Draft is a dead end without a `post.md` — the architecture has Shape write `post.md` once the title is set, which is ST-4; the Shape → Draft gate keeps a post from Draft before that.
  - `[low]` `[reject]` The toolbar has no arrow keys — carried: every action works by keyboard; EXPERIENCE.md sets a working baseline, not an audit.
  - `[low]` `[defer]` DW-1 says CLAUDE.md is left alone, and the diff edits it — carried: already deferred. The plan's task changed only what `/studio` does now; the ledger is the orchestrator's.
  - `[medium]` `[patch]` A post opened on a detached HEAD never shows its buffer once the branch is back, and new typing overwrites it — the edits are now restored when the post becomes editable, with the prompt if the disk changed; tests added.
  - `[low]` `[reject]` After a reconnect the studio's own idle commit reads as an outside change — carried: needs an idle commit in the short gap of a lost stream; the text is safe either way.
  - `[low]` `[reject]` The closing request has a 64 KiB limit — carried: see above.
  - `[low]` `[reject]` A leftover buffer found on another branch, or after a failed first request, never arms its timer — carried: the edits still come back as unsaved. The fix above makes that true on a detached HEAD too.
  - `[low]` `[reject]` A made commit can be reported as a failed save — same as the Blind Hunter row.
  - `[low]` `[reject]` "Keep mine" over broken front matter can save a post as Seed — needs front matter broken outside during unsaved edits, on a post with no studio commit yet.
  - `[low]` `[reject]` A restore that fails during the rollback hides the commit's error — needs a disk that fails twice; the text is still in the tab and the buffer.
  - `[low]` `[reject]` An outside write between the hash check and the write is lost — a gap of milliseconds, and closing it takes a second check.
  - `[low]` `[reject]` A no-op save can open a PR when the merged PR's head isn't known here — needs GitHub's "Update branch" with no pull, then a save with nothing new; the draft PR it opens is harmless.
  - `[low]` `[reject]` A lookup can answer with another branch's PR — needs a branch switch during a lookup, with the second answer first; the next lookup corrects it.
  - `[medium]` `[patch]` A second gh account with a bad token blocks the PR — same entry as the `--active` fix.
  - `[low]` `[reject]` An event stream refused with an error status never reconnects — needs the dev server up with its studio route failing. Focus still refreshes the badge, and a save still checks the disk first.
  - `[low]` `[reject]` A ready PR's badge hides unpushed commits — carried: see above.
  - `[low]` `[reject]` The Code button doesn't lengthen its fence around an inner fence — rare in a post, visible at once and undone with ⌘Z.
  - `[medium]` `[patch]` Opening a post with a stale buffer is untested — test added.
  - `[medium]` `[patch]` A step change that only raises the stage is untested — test added.
  - `[medium]` `[patch]` A step change with nothing to commit isn't tested to push the waiting commits — test added.
  - `[medium]` `[patch]` A save after a failed push isn't tested to stay local — added to the REQ-21.1 test.
  - `[medium]` `[patch]` A failed lookup with a known PR is untested at the badge and the save — test added.
  - `[medium]` `[patch]` The list's badge is untested for buffered or uncommitted edits — tests added.
  - `[medium]` `[patch]` The page's answer to a buffer write that conflicts is untested — test added.
  - `[medium]` `[patch]` The footer's "opens a draft PR" is untested — table test added.
  - `[medium]` `[patch]` The ⌘S test for a read-only post only opens the list — it now opens one.
  - `[medium]` `[patch]` Retry after a failed step change does a plain save — same entry as the Blind Hunter row.
  - `[false]` `[reject]` The prose Verify walk gives no push at Seed → Shape — carried: it does with an edit, as REQ-10 and the ticket's table say.
  - `[false]` `[reject]` Shape → Draft needs a hand edit, and Finish → Publish is off — carried: Shape's fields and publishing belong to ST-4 and ST-6.
  - `[low]` `[reject]` "PR not opened" can show before a save — carried: none of the 13 states says "PR unknown"; this one gives the reason and the fix.
  - `[false]` `[reject]` No Source-mode fallback — carried: it's for an editor that fails the round trip, and this one holds the file's own text.
  - `[false]` `[reject]` Additions beyond the text: more blocked states, "Checking git…", the `moved` code — carried: `git commit --only` fails in a merge or cherry-pick; the other two are the cold state and how REQ-18 and REQ-31.1 work together.
  - `[low]` `[reject]` Browser and server tests never meet — carried: the first pass's live run joined them.
  - `[false]` `[reject]` The end-to-end test's pushed step is the back move — carried: forward with an edit has its own test.
  - `[false]` `[reject]` REQ-21.1 is tested on the server only — the ticket's table asks for a server test.
  - `[low]` `[reject]` REQ-23's browser events only reach a stubbed retry — same as browser and server tests not meeting; the table asks for server and component tests, and both exist.
  - `[low]` `[reject]` The 2-minute default isn't exercised — carried: checked live in the first pass.
  - `[low]` `[reject]` The buffer file and the restore are tested apart — same cause; each side is tested on the same format.
  - `[medium]` `[patch]` The watcher and reload hooks are tested apart — carried: the watcher test from the first pass is there.
  - `[false]` `[reject]` The blocked route test makes a `rebase-merge` folder, not a rebase — that folder is what git makes and the port reads; the port's own test runs a real rebase.
  - `[false]` `[reject]` No test drives every route for renames — carried: the guard refuses `git mv`, and no server code renames in `posts/`.
  - `[false]` `[reject]` CLAUDE.md and the start-writing skill changed — a planned task: both said the studio is read-only.
  - `[low]` `[defer]` DW-1 says CLAUDE.md is left alone, and the diff edits it — carried: see above; already deferred.

## Design Notes

**Editor.** CodeMirror 6 holding the Markdown itself, styled live: headings, bold, italic, links, quotes, lists and code look formatted, and markers are hidden except around the cursor. The document is the file's text, so AD-7 holds by construction and ST-5 can anchor cards to text offsets. TipTap (already in the tree) re-serializes Markdown and would fail AD-7. Set `lineSeparator` to `\r\n` only when every ending is CRLF, else `\n`, and read with `sliceDoc()`: this keeps mixed endings exact. Source mode is the same text in mono without the styling. The image button inserts Markdown; upload is ref 6.

**Editing state.** The page keeps the server's `PostView` and, per file, the edited text after the front part (front matter plus the blank lines below it). The full file is built from the *current* view's front part, so a stage the server moved is never undone. After any commit the page takes the new view and stays dirty only if the text still differs, so typing during a save survives.

**Files per step.** Seed edits `seed.md` and `notes.md` (created when it gets text). Other steps, or a post with no `seed.md`, edit `post.md`, else `seed.md`. Shape says its fields arrive with ST-4. A post with a front matter error stays raw and read-only.

**Queue.** Writes (commit, push, PR) go through the port's one queue, and the hash check runs inside it with the commit. Reads (`state`, history, `gh pr list` for display) don't wait for it, or the badge couldn't say "pushing…". Read with `--no-optional-locks`.

**Commit.** Write the files, `git add -A -- posts/<slug>`, no-op when `git status --porcelain` is empty for the folder, else `git commit --only --trailer … -m <subject> -- posts/<slug>`. A dirty folder with no tab edits (an outside edit that was loaded) is still something to save, and shows as Unsaved.

**Push.** Always the explicit refspec `refs/heads/<branch>:refs/heads/<branch>` with `-u origin`. Count unpushed against `refs/remotes/origin/<branch>`, else `origin/main`: `git worktree add` can leave the upstream set to `origin/main`.

**PR lookup.** `gh pr list --head <branch> --state all`, skipping cross-repository PRs, because the repo is public and forks can share a branch name. An open PR wins, else the newest merged one; a closed one counts as none. A failed lookup keeps the last known PR; with none known, the badge is PR not opened with the reason, and Retry only looks again. Retry pushes or creates only what a save, step change or Sync already asked for.

**When a PR is opened.** After a save or a step change with no open PR, if the branch has commits the last PR didn't have (`<headRefOid>..HEAD` for a merged one, else `origin/main..HEAD`). This also covers a ⌘S with nothing new after an idle commit. An idle commit and Sync never open one. If the lookup fails, push and try to create it (AD-8).

**Answers.** A save or step answers as soon as the commit is done, with the new view and state. The push and PR go on in the background and report through `/events`. A step change with no commit pushes only when something is unpushed.

**Blocked state.** Read the markers through `git rev-parse --git-path` (this is a linked worktree). During a rebase HEAD is detached; take the branch from the rebase's `head-name`, so the post stays open and editable. Blocked is checked before the 403 guard. The page never replaces an open editor with the read-only view because of a git state.

**Buffer.** `PUT` with a stale `base` still writes the buffer, then answers 409, so a conflict can't cost text; the idle guard keeps it from being committed. Empty `files` deletes it ("Load theirs"). The timer is armed again for a buffer found after a server restart.

**Disk watcher.** Debounce, then compare hashes inside the queue, so half-finished studio writes never count. Keep mine saves with the new disk hash as `base`.

**Reloads.** Once mounted, the page listens for `vite:beforeFullReload` and turns off the content reload (path `*`), for example by pointing the payload at an `.html` path that isn't this page. Pre-bundle the editor packages so Vite never needs that reload itself.

**Stepper.** Forward is one step, by the footer button. Clicking an earlier step goes back; a future step only shows its gate. Finish's gate says publishing arrives with ST-6.

## Verification

**Commands:** (start the first three together in one call; run the build after them, because `check` and `build` both write `.astro/`)
- `npx vitest run plugins/writing-studio` -- expected: all pass, old and new.
- `npx vitest run src scripts` -- expected: all pass.
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: succeeds, `check-no-studio` passes, no path in `dist/` contains `studio`.

**Manual checks:**
- In a throwaway clone under the scratch folder, on `blog/<slug>`, with a local bare `origin` and a `gh` stub first on `PATH`, run `npm run dev -- --port <free port>`. In a browser: edit `seed.md`, press ⌘S, see `draft PR #n · up to date`; move Seed → Shape and see one push; edit a published post and see no page reload; change the file outside and see "Reloaded". `git log --format='%(trailers)'` shows the three trailers on every studio commit and only `posts/<slug>/` paths. Stop the server afterwards.

## Auto Run Result

Status: built

**Summary:** `/studio` edits, saves and steps this worktree's post. Each save is a labeled commit in the post's folder; the first one pushes and opens a draft PR, and a step change pushes. This follow-up review fixed three defects and closed nine test gaps. No operator actions are owed.

**Files changed in this pass:**
- `plugins/writing-studio/src/app/useEditing.ts` -- Retry repeats a failed step change; a buffer is restored once the post becomes editable
- `plugins/writing-studio/src/app/Workspace.tsx` -- the alert's Retry uses it
- `plugins/writing-studio/src/server/git.ts` -- `gh auth status` runs with `--active`
- `plugins/writing-studio/src/server/git-fixtures.ts` -- the `gh` stub can have a second account with a bad token
- `plugins/writing-studio/src/server/saver.test.ts`, `plugins/writing-studio/src/app/StudioApp.test.tsx` -- tests for the three fixes and the nine gaps

**Files changed in the first pass** (commit 7bb0fc5):
- `plugins/writing-studio/src/server/` -- the guarded git port, the saver, the routes, the watcher, and their tests
- `plugins/writing-studio/src/shared/` -- the 13 badge states, the stage rule, gates and file splitting
- `plugins/writing-studio/src/app/` -- the editor, editing state, badge, stepper, footer, prompts and styles
- `package.json`, `package-lock.json` -- the editor packages, dev only
- `CLAUDE.md`, `.claude/skills/start-writing/SKILL.md` -- what `/studio` does now

**Review findings:** 54 from four lenses. 14 were patched in this pass, as 12 entries: 0 high, 12 medium, 0 low. Nothing new was deferred. 37 were rejected; the other three repeat rows from the first pass (one patched, two deferred).

Rejected in this pass:
- A made commit can be reported as a failed save — true if deleting the step file or buffer, or the read after the commit, throws. That needs a disk error right after a commit that worked, and the fix is more guards.
- `git add -A` commits every file in the post folder — REQ-15 says to commit the post folder. Nothing outside it can get in (INV-1).
- The rollback can overwrite an outside edit — needs an outside write during a commit that then fails; the repo has no commit hooks to make that slow.
- Every save reads the whole log, which is capped at 4 MB — the log is 186 KB now, 5% of the cap. Caching is more machinery than that is worth.
- Draft is a dead end without a `post.md` — the architecture has Shape write `post.md` once the title is set, which is ST-4; the Shape → Draft gate keeps a post from Draft before that.
- "Keep mine" over broken front matter can save a post as Seed — needs front matter broken outside during unsaved edits, on a post with no studio commit yet.
- A restore that fails during the rollback hides the commit's error — needs a disk that fails twice; the text is still in the tab and the buffer.
- An outside write between the hash check and the write is lost — a gap of milliseconds, and closing it takes a second check.
- A no-op save can open a PR when the merged PR's head isn't known here — needs GitHub's "Update branch" with no pull, then a save with nothing new; the draft PR it opens is harmless.
- A lookup can answer with another branch's PR — needs a branch switch during a lookup, with the second answer first; the next lookup corrects it.
- An event stream refused with an error status never reconnects — needs the dev server up with its studio route failing. Focus still refreshes the badge, and a save still checks the disk first.
- The Code button doesn't lengthen its fence around an inner fence — rare in a post, visible at once and undone with ⌘Z.
- REQ-21.1 is tested on the server only — the ticket's table asks for a server test.
- The blocked route test makes a `rebase-merge` folder, not a rebase — that folder is what git makes and the port reads; the port's own test runs a real rebase.
- CLAUDE.md and the start-writing skill changed — a planned task: both said the studio is read-only.
- Three more rows repeat a cause above or below: the failed-save report, REQ-23's stubbed retry, and the buffer file and its restore tested apart.

Rejected again, with the first pass's reasons:
- A ready PR's badge hides unpushed commits — the architecture's rule order and EXPERIENCE.md's text ask for this; the popover shows the count.
- "Auto-merge on" is never checked — the text is fixed by EXPERIENCE.md, and auto-merge.yml turns it on for every ready PR.
- The first badge waits for GitHub — editing and saving work meanwhile, and "Checking git…" is the specified cold state.
- Two tabs on one post overwrite each other's buffer — one user, and it needs unsaved edits in both.
- The closing request has a 64 KiB limit — rare, and at most 5 seconds of text.
- The toolbar has no arrow keys — every action works by keyboard; EXPERIENCE.md sets a working baseline, not an audit.
- After a reconnect the studio's own idle commit reads as an outside change — needs an idle commit in the short gap of a lost stream; the text is safe either way.
- A leftover buffer found on another branch, or after a failed first request, never arms its timer — the edits still come back as unsaved. The fix above makes that true on a detached HEAD too.
- The prose Verify walk gives no push at Seed → Shape — it does with an edit, as REQ-10 and the ticket's table say.
- Shape → Draft needs a hand edit, and Finish → Publish is off — Shape's fields and publishing belong to ST-4 and ST-6.
- "PR not opened" can show before a save — none of the 13 states says "PR unknown"; this one gives the reason and the fix.
- No Source-mode fallback — it's for an editor that fails the round trip, and this one holds the file's own text.
- Additions beyond the text: more blocked states, "Checking git…", the `moved` code — `git commit --only` fails in a merge or cherry-pick; the other two are the cold state and how REQ-18 and REQ-31.1 work together.
- Browser and server tests never meet — the first pass's live run joined them.
- The end-to-end test's pushed step is the back move — forward with an edit has its own test.
- The 2-minute default isn't exercised — checked live in the first pass.
- No test drives every route for renames — the guard refuses `git mv`, and no server code renames in `posts/`.

**Follow-up review:** false. No high finding was patched, so the work has converged.

**Verification (after the patches):**
- `npx vitest run plugins/writing-studio`: 646 passed. `npx vitest run src scripts`: 766 passed.
- `npm run check`: 0 errors. `npm run build`: passes, `check-no-studio` clean, no `studio` path in `dist/`.
- The tests for the three fixes failed before them. Each gap's test was run against code broken the way its finding describes, and failed there.
- The manual browser walk wasn't repeated. The first pass did it, before these fixes; component and server tests cover them.

**Residual risks:**
- `git push` and `gh pr create` haven't run against real GitHub; Adam's first real save is that check.
- A save made while a push is running waits for the push (AD-10).
- A ready PR's badge doesn't show unpushed commits, as specified; auto-merge can land the PR without them. The popover shows the count.
- Until ST-4, Shape's title, point and audience are set by hand in the file.
