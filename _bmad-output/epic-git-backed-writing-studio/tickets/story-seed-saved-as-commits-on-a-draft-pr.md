---
id: 3
type: story
title: "Seed saved as commits on a draft PR"
parent: epic-git-backed-writing-studio
covers: [REQ-09, REQ-10, REQ-12, REQ-14, REQ-15, REQ-16, REQ-17, REQ-18, REQ-19, REQ-20, REQ-21, REQ-22, REQ-23, REQ-24, REQ-25, REQ-26, REQ-27, REQ-28, REQ-30, REQ-31, REQ-32, REQ-33, REQ-34, REQ-35, REQ-81, REQ-85, REQ-95, REQ-96, REQ-97]
okrs: [OKR-2]
invariants: [INV-1, INV-2, INV-4, INV-5, INV-6, INV-7]
context: [_bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/BadgeStates.dc.html, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Main.dc.html, plugins/writing-studio/src/server/pr.ts, plugins/writing-studio/src/server/middleware.ts, plugins/writing-studio/src/shared/garden.ts, src/lib/posts.ts, .github/workflows/auto-merge.yml]
after: [2]
refined: true
hitl: false
risk: high
---

# Seed saved as commits on a draft PR

## Description

Adam edits this worktree's post, saves it as human commits with trailers, gets a draft PR on the first save, and moves between steps with a push. This story is the spine ST-4 to ST-6 build on: the guarded git port, the commit trailers, the 13-state save badge, the buffer and idle commit, the disk watcher and the rich editor.

## Requirements

### Save and trailers

- **REQ-15 — Save:** WHEN Adam presses ⌘S or Save, the studio shall commit the post folder as a human commit.
- **REQ-96 — Post trailer:** The studio shall add `Studio-Post: <slug>` to every studio commit.
- **REQ-96.1 — Author and step trailers (INV-2):** The studio shall add `Studio-Author` and `Studio-Step` trailers to every studio commit.
- **REQ-32 — Lossless round trip:** IF Adam opens and saves a file without changes, THEN the studio shall produce no diff and no commit.
- **REQ-35 — Front matter out of the editor:** The rich editor shall show the post body without its front matter.
- **REQ-81 — Studio never renames:** The studio shall never rename a post folder.
- **INV-1 — Path scope:** IF a studio commit would include a path outside this worktree's post folder, THEN the studio shall refuse the commit.
- **INV-5 — Append-only:** The git port shall refuse amend, reset, rebase, merge and every force push.

### Branch and draft PR

- **REQ-19 — Draft PR on first save:** WHEN a save completes and no open PR exists for the branch, the studio shall push the branch once.
- **REQ-19.1 — Open the draft PR:** WHEN that push succeeds, the studio shall open a draft PR for the branch.
- **REQ-19.2 — No other push:** WHEN a save completes and an open PR exists, the studio shall not push.
- **REQ-33 — New PR after early merge:** IF the branch's PR has merged, THEN the next save shall open a new draft PR from the same branch.
- **REQ-97 — No rebase:** The studio shall never rebase or merge a `blog/<slug>` branch.
- **REQ-20 — Sync:** WHEN Adam clicks Sync or presses ⌘⇧S, the studio shall push the branch.
- **REQ-21 — Push failure:** IF a push fails, THEN the studio shall keep the commit local and show "push failed" with Retry.
- **REQ-21.1 — Step change still completes:** IF the push after a step change fails, THEN the studio shall keep the new step.
- **REQ-22 — gh not logged in:** IF `gh` isn't logged in, THEN the studio shall commit and show "PR not opened" with `gh auth login`.
- **REQ-23 — Offline retry:** WHILE the badge shows Push failed or PR not opened, the studio shall retry on the `online` event and on window focus.
- **REQ-24 — Blocked git state:** IF a rebase, merge conflict or detached HEAD exists, THEN the studio shall block saves and show the reason.
- **REQ-24.1 — Edits kept:** WHILE saves are blocked, the studio shall keep Adam's edits in the tab and offer Retry.
- **REQ-25 — Not a git worktree:** IF the studio runs outside a git worktree, THEN the studio shall block every save.

### Steps

- **REQ-09 — Current step:** The studio shall take the current step from `.studio/step/<slug>.json` when its `headSha` equals `HEAD`.
- **REQ-09.2 — Step file wins:** IF the step file's `headSha` differs from `HEAD`, THEN the studio shall ignore the step file and use the trailer step from ST-2.
- **REQ-10 — Step change commits:** WHEN Adam makes a step change, the studio shall commit pending edits with the new step in `Studio-Step`.
- **REQ-10.1 — Step change pushes:** WHEN that commit completes, the studio shall push the branch.
- **REQ-95 — No empty commits:** IF a step change has nothing to save, THEN the studio shall make no commit and write `.studio/step/<slug>.json`.
- **REQ-95.1 — Step rides the next save:** WHEN the next save for the post commits, the studio shall carry the waiting step in `Studio-Step` and delete the step file.
- **REQ-12 — Forward gates:** WHILE a step's forward gate is not met, the studio shall disable the forward button and show the gate inline.
- **REQ-12.1 — Seed gate:** WHILE `seed.md` is empty, the studio shall keep "Move to Shape →" disabled.
- **REQ-14 — Stage follows step:** WHEN a step change completes, the studio shall set `stage` to the higher of the current stage and the step's stage.
- **REQ-14.1 — Seed save stage:** WHEN a Seed save commits a non-empty seed, the studio shall move `stage: seed` to `growing`.
- **REQ-34 — Live post banner:** WHILE a post has `stage: published`, the studio shall show a banner that saving changes the live post after merge.

### Buffer, idle commit and disk changes

- **REQ-16 — Buffer unsaved edits:** WHILE unsaved edits exist, the studio shall write them to `.studio/buffer/<slug>.json` every 5 seconds.
- **REQ-16.1 — Restore after crash:** WHEN Adam opens a post whose buffer differs from disk, the studio shall restore the buffer as unsaved edits.
- **REQ-18 — Idle commit:** WHEN unsaved edits stay unchanged for 2 minutes, the studio server shall commit them as human without a push.
- **REQ-18.1 — Idle commit guard:** IF the buffer's base differs from the disk hash when the idle timer fires, THEN the studio server shall skip the commit.
- **REQ-17 — Confirm leaving:** IF Adam leaves the workspace with unsaved edits, THEN the studio shall ask before it leaves.
- **REQ-30 — Reload on disk change:** IF `post.md` changes on disk and no unsaved edits exist, THEN the studio shall reload and say "Reloaded: the file changed outside the studio".
- **REQ-31 — Disk conflict:** IF `post.md` changes on disk while unsaved edits exist, THEN the studio shall ask "Keep mine" or "Load theirs".
- **REQ-31.1 — Stale base:** IF a write route's `base` differs from the disk hash, THEN the studio server shall answer `409`.

### Save badge and keyboard

- **REQ-26 — Badge always visible:** The studio shall show the save badge on every surface, with the full branch name.
- **REQ-27 — Badge states:** The save badge shall show exactly one of the 13 states in EXPERIENCE.md's Save badge states table.
- **REQ-28 — Badge refresh:** WHEN the window regains focus, or a save or push ends, the save badge shall refresh its state.
- **REQ-85 — Keyboard:** The studio shall bind ⌘S, ⌘⇧S and Esc as EXPERIENCE.md's Accessibility section lists them.
- **REQ-85.1 — Badge announcements:** The studio shall announce badge changes politely, and blocked states assertively.

## Invariants & Boundaries

- Binding invariants: `INV-1` (path scope), `INV-2` (labeled commits), `INV-4` (one writable post), `INV-5` (history is append-only), `INV-6` (dev-only), `INV-7` (no token in the browser)
- Must not change: `.github/workflows/auto-merge.yml`; the studio never calls `gh pr merge` (AD-9).
- Must not change: paths Adam staged by hand outside `posts/<slug>/` stay out of every studio commit (`--only`).
- Must not change: the old EmDash studio page still works until ST-6.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-15, REQ-96, REQ-96.1 | Save with an edit to `seed.md` | One commit, subject `Save <slug>`, trailers `Studio-Author: human`, `Studio-Step: seed`, `Studio-Post: <slug>` | Git port test against a real temp repo |
| INV-1 | Commit request with a file outside `posts/<slug>/`; a hand-staged `README.md` | Refused; `git diff-tree --name-only` of each commit lists only `posts/<slug>/` | Git port test |
| INV-5, REQ-97 | `guardedRun` called with `--amend`, `--force`, `-f`, `--force-with-lease`, `+main`, `rebase`, `merge`, `reset` | Every call rejected before it runs | Unit test on the allowlist |
| REQ-32, REQ-35 | Open and save every `posts/*/post.md` and every fixture unchanged | No commit; editor round trip is byte-identical; body shows without front matter | Round-trip test (AD-7) |
| REQ-19, REQ-19.1, REQ-19.2 | First save with no open PR; a second save | One push and one `gh pr create --draft`; badge `draft PR #n · up to date`; the second save does not push | Test with a bare remote and a `gh` stub |
| REQ-33 | PR state merged, then a save | Push, then a new draft PR from the same branch; no rebase | Test with a `gh` stub |
| REQ-21, REQ-22, REQ-23 | Push fails; `gh auth status` fails; then `online` fires | `Saved locally · push failed` + Retry; `PR not opened (gh isn't logged in)` + Retry; retry runs once on `online` and on focus | Server and component tests |
| REQ-21.1 | Step change whose push fails | Badge `Saved locally · push failed`; the workspace shows the new step | Server test |
| INV-4 | `save`, `step` or `buffer` with a slug other than this worktree's post | `403` | Server test |
| AD-11 | `git check-ignore .studio/buffer/x` | Succeeds | Unit test |
| REQ-24, REQ-24.1, REQ-25 | Rebase in progress; merge conflict; detached HEAD; folder outside git | Saves blocked with the reason; edits stay in the tab; `Can't save · not a git worktree` | Test against a real temp repo |
| REQ-09, REQ-09.2, REQ-95, REQ-95.1 | Draft → Revise with nothing to save, reload, then save | No commit; step file written; reload opens Revise; next save carries `Studio-Step: revise`; step file gone | Server test |
| REQ-10, REQ-10.1, REQ-14, REQ-14.1 | Seed → Shape with an edit; a back move on a published post | One commit with `Studio-Step: shape` and `stage: growing`, then a push; the back move leaves `stage: published` | Server test |
| REQ-12, REQ-12.1 | Empty `seed.md` | "Move to Shape →" disabled with the gate inline and on the future step's tooltip | Component test |
| REQ-16, REQ-16.1, REQ-18, REQ-18.1 | Type, wait 5 s; kill the tab; reopen; wait 2 min idle; change the disk first | Buffer file written; edits restored; idle commit `Save <slug> (idle)` with no push; with a changed disk no commit | Server test with fake timers |
| REQ-17 | Leave with unsaved edits | Confirm prompt | Component test |
| REQ-30, REQ-31, REQ-31.1 | External edit with no unsaved edits; with unsaved edits; a save with a stale base | "Reloaded: …"; "Keep mine" / "Load theirs"; `409` | Server and component tests |
| REQ-26, REQ-27, REQ-28 | Each of the 13 inputs | `badgeState()` returns exactly that state's text; badge refreshes on focus and after each save or push | Table-driven unit test plus component test |
| REQ-34 | Open a published post | The live post banner shows | Component test |
| REQ-85, REQ-85.1 | ⌘S, ⌘⇧S, Esc; a badge change; a blocked state | Save, Sync, close and return focus; polite and assertive live regions | Component test |
| REQ-81 | Every route | No route renames or moves a post folder | Code search test plus server test |

Verify: In a throwaway `blog/<slug>` worktree with a remote, edit `seed.md`, press ⌘S and see a draft PR open with the badge reading `blog/<slug> · draft PR #n · up to date`; move Seed → Shape and see one push; `git log --format='%(trailers)'` shows `Studio-Author`, `Studio-Step` and `Studio-Post` on every studio commit and nothing outside `posts/<slug>/`.

## References

- parent — _bmad-output/epic-git-backed-writing-studio/epic-git-backed-writing-studio.md, section Requirements
- prd — _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md, section Rules, edge cases and failure modes
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#save-badge-states
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#step-flow
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#flow-d-the-pr-merged-before-the-post-was-final
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#state-patterns
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#accessibility
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/BadgeStates.dc.html
- architecture — _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md (Git port, Badge, Commit message and trailers, Save step change and the first draft PR, Buffer idle commit and disk changes, AD-4 to AD-11)

## Notes

- Seed has no mockup (ux-epic, Mockups and visual references); follow Main.dc.html's workspace layout and the Step flow table.
- High risk: beyond the table, one end-to-end test drives save → first push → draft PR → step change → push through the real git port against a local bare remote, with `gh` replaced by a stub that records its arguments. The build opens no real GitHub PR; Adam's first real save is the live check.
- The editor library is the builder's choice, judged by AD-7's round-trip test; an editor that fails it opens that post in Source mode.
