---
type: epic
title: "Adam writes, revises and publishes a post in a git-backed studio"
okrs: [OKR-1, OKR-2, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9, INV-10]
sources:
  - _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md
companions:
  - _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/ux-epic-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/
after: []
status: in-progress
refined: true
risk: high
---

# Writing Studio, git-backed

## Description

Slice 2 of taking EmDash off the site. A dev-only Writing Studio at `/studio` edits `posts/<slug>/` directly, saves every change as a commit with `Studio-*` trailers, keeps one writable post per `blog/<slug>` worktree, and publishes by marking the draft PR ready so auto-merge lands it. Outside agents plant seeds and drafts in post folders, and an agent can run on Codex once the secrets proof passes. The [epic PRD](prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md) holds the journeys and failure table, the [technical design](arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md) the seams and AD-1 to AD-16, and the [epic UX](ux-epic-writing-studio/ux-epic-writing-studio.md), [EXPERIENCE.md](ux-epic-writing-studio/EXPERIENCE.md) and [DESIGN.md](ux-epic-writing-studio/DESIGN.md) the screens, copy and tokens.

## Outcome

Adam takes a post from seed to published in the studio, and every agent and human edit on the way lands on main as a labeled commit the learning loop can read (OKR-1 to OKR-3).

## OKRs

Bands accepted by Adam on 2026-12-28, 90-day window from the epic landing on main. `OKR-N` is the PRD's `KR-N`.

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | Published posts whose publish commit carries `Studio-Step: publish` (PRD KR-1) | 0 | 1 | 2 | 3 or more | `git log main -- 'posts/*/post.md'`, Adam at the 90-day check (REQ-88) | 6 |
| OKR-2 | Share of non-merge commits touching `posts/` on main that carry `Studio-Author` (PRD KR-2) | 0% | 90% | 98% | 100% | `npm run trailer-report` in `learn-blog-finals`, every run (REQ-89) | 1, 3 |
| OKR-3 | Published studio posts with a human commit directly after an agent commit (PRD KR-3, pass or fail) | none | every published studio post | every published studio post | every published studio post | History "your edit" markers and the trailer report (REQ-56, REQ-89) | 1, 5 |

## Invariants

- **INV-1 — Path scope:** IF a studio commit would include a path outside this worktree's post folder, THEN the studio shall refuse the commit.
- **INV-2 — Labeled commits:** The studio shall add `Studio-Author` and `Studio-Step` trailers to every studio commit.
- **INV-3 — Human-first gate:** IF unsaved human edits exist when an agent action starts, THEN the studio shall commit those edits as human before the agent runs.
- **INV-4 — One writable post:** The studio shall write only this worktree's post.
- **INV-5 — History is append-only:** The studio shall never amend, reset or force-push a commit.
- **INV-6 — Dev-only:** The production build shall contain no studio code.
- **INV-7 — No token in the browser:** The studio shall keep every token and secret on its server.
- **INV-8 — No silent fallback:** IF an agent setting fails, THEN the studio shall not run that agent on another provider, model or effort.
- **INV-9 — Codex gate:** WHILE no secrets proof has passed for the current Codex version, macOS version, launch config, attack suite and the agent's model, the studio shall send no post content to Codex.
- **INV-10 — Hidden until published:** The site shall render only posts with `stage: published`.

## Requirements

Verbatim from the PRD (version 1.2.0); `(OKR-N)` replaces the PRD's `(KR-N)` tag.

### Post list and entry

- **REQ-01 — List every post:** The studio shall list every post folder with its title, slug, stage, step, source and last-updated time.
- **REQ-02 — Pin this worktree's post:** The studio shall pin this worktree's post at the top of the post list.
- **REQ-03 — Read-only rows:** The studio shall label every read-only post row "Read-only" in the post list.
- **REQ-04 — Copy start command:** WHEN Adam opens a read-only post, the studio shall offer a copy button for `/start-writing <slug>`.
- **REQ-05 — Bad front matter row:** IF a post's front matter fails validation, THEN the studio shall show the row with an inline error naming the field.
- **REQ-06 — List load error:** IF the studio can't read `posts/`, THEN the studio shall show an inline error with Retry instead of the rows.
- **REQ-07 — Provenance line:** The studio shall show who made a post's first commit and how long ago, from its trailers.
- **REQ-08 — Entry step:** IF a post has no studio commits, THEN the studio shall open the post at the step its stage maps to.

### Steps

- **REQ-09 — Current step:** The studio shall take the current step from the post's waiting step in `.studio/step/<slug>.json` when it was written at the current `HEAD`, and otherwise from the `Studio-Step` trailer of the post's latest studio commit.
- **REQ-10 — Step change commits and pushes:** WHEN Adam makes a step change, the studio shall commit pending edits, then push the branch.
- **REQ-11 — Finish to Publish skips the push:** WHEN Adam moves from Finish to Publish, the studio shall commit the Finish fields without a push.
- **REQ-12 — Forward gates:** WHILE a step's forward gate is not met, the studio shall disable the forward button and show the gate.
- **REQ-13 — No step change while streaming:** WHILE an agent reply is streaming, the studio shall disable every step change.
- **REQ-14 — Stage follows step:** WHEN a step change completes, the studio shall set `stage` to the higher of the current stage and the value the step flow table gives for the new step, so a back move never lowers the stage.

### Saving, branch and PR

- **REQ-15 — Save:** WHEN Adam presses ⌘S or Save, the studio shall commit the post folder as human.
- **REQ-16 — Buffer unsaved edits:** WHILE unsaved edits exist, the studio shall write them to the working folder, `.studio/`, every 5 seconds.
- **REQ-17 — Confirm leaving:** IF Adam leaves the workspace with unsaved edits, THEN the studio shall ask before it leaves.
- **REQ-18 — Idle commit:** WHEN unsaved edits stay unchanged for 2 minutes, the studio shall commit them as human without a push.
- **REQ-19 — Draft PR on first save:** WHEN the first save on `blog/<slug>` completes, the studio shall open a draft PR for the branch. A save with no open PR pushes once to open it (architecture AD-8).
- **REQ-20 — Sync:** WHEN Adam clicks Sync or presses ⌘⇧S, the studio shall push the branch.
- **REQ-21 — Push failure:** IF a push fails, THEN the studio shall keep the commit local and show "push failed" with Retry.
- **REQ-22 — gh not logged in:** IF `gh` isn't logged in, THEN the studio shall commit and show "PR not opened" with the fix command.
- **REQ-23 — Offline retry:** WHILE the network is unavailable, the studio shall retry pending pushes on reconnect and on window focus.
- **REQ-24 — Blocked git state:** IF a rebase, merge conflict or detached HEAD exists, THEN the studio shall block saves and show the reason.
- **REQ-25 — Not a git worktree:** IF the studio runs outside a git worktree, THEN the studio shall block every save.
- **REQ-26 — Badge always visible:** The studio shall show the save badge on every surface, with the full branch name.
- **REQ-27 — Badge states:** The save badge shall show exactly one of the 13 states in [Save badge states](ux-epic-writing-studio/EXPERIENCE.md#save-badge-states).
- **REQ-28 — Badge refresh:** WHEN the window regains focus, or a save or push ends, the save badge shall refresh its state.
- **REQ-29 — Read-only workspace:** WHILE a read-only post is open, the studio shall disable editing and agent actions and keep History available.
- **REQ-30 — Reload on disk change:** IF `post.md` changes on disk and no unsaved edits exist, THEN the studio shall reload the post and say so.
- **REQ-31 — Disk conflict:** IF `post.md` changes on disk while unsaved edits exist, THEN the studio shall ask "Keep mine" or "Load theirs".
- **REQ-32 — Lossless round trip:** IF Adam opens and saves a file without changes, THEN the studio shall produce no diff.
- **REQ-33 — New PR after early merge:** IF the draft PR has merged, THEN the next save shall open a new draft PR from the same branch.
- **REQ-34 — Live post banner:** WHILE a post has `stage: published`, the studio shall show a banner that saving changes the live post after merge.
- **REQ-35 — Front matter out of the editor:** The rich editor shall show the post body without its front matter.

### Agents in Shape and Draft

- **REQ-36 — Shape proposals:** WHEN Adam enters Shape, the studio shall ask Clio for titles and the Skeptic for the point and audience.
- **REQ-37 — Drafter writes the post:** WHEN a Drafter round completes, the studio shall write the Drafter's output to `post.md` as one agent commit.
- **REQ-38 — Panel comments only:** The studio shall show Clio, the Editor and the Skeptic replies in the thread without writing them to the post folder.
- **REQ-39 — Stop:** WHEN Adam stops the Drafter, the studio shall show the streamed text without writing it, and offer "Keep this partial draft".
- **REQ-40 — Agent failure:** IF an agent fails, THEN the studio shall show the error on that agent's turn and keep the other replies.
- **REQ-41 — Agent retry:** WHEN Adam clicks Retry on a failed turn, the studio shall send the same message to that agent only.
- **REQ-42 — Version strip:** The studio shall show each Drafter commit as a version chip with its one-line summary.
- **REQ-43 — Human-first notice:** WHEN the human-first gate commits edits, the studio shall post "Saved your edits first (<sha>)" in the thread.

### Revise

- **REQ-44 — Agents only on request:** WHILE the step is Revise, the studio shall run an agent only when Adam asks about selected text.
- **REQ-45 — Stale card:** IF the text under a suggestion card changes, THEN the studio shall mark the card "Text changed" and offer only Dismiss.
- **REQ-46 — Accept a card:** WHEN Adam accepts a suggestion card, the studio shall apply the change as one agent commit.
- **REQ-47 — Edit a card:** WHEN Adam saves an edited suggestion card, the studio shall commit the agent's version, then Adam's edit, as two commits.
- **REQ-48 — Dismiss a card:** WHEN Adam dismisses a suggestion card, the studio shall remove the card without a commit.

### Agent settings and send notice

- **REQ-49 — Settings per turn:** The studio shall read the committed defaults and the personal overrides in `.studio/agents.json` before every agent turn, with overrides winning.
- **REQ-50 — Show the setting:** The studio shall show each agent's setting as `provider/model · effort` on the roster, every reply and every card.
- **REQ-51 — Keep the ran-on setting:** The studio shall keep, on each reply and card, the setting that produced the reply.
- **REQ-52 — New conversation on provider change:** WHEN an agent's provider changes, the studio shall start a new conversation for that agent only.
- **REQ-53 — Bad setting:** IF an agent's setting is invalid, THEN the studio shall show an error naming the file and the problem, and send nothing.
- **REQ-54 — Send notice:** The studio shall name, beside Send and on every agent action, each company the post goes to and the login used.

### History

- **REQ-55 — History list:** The studio shall list the commits that touch the post folder, newest first, with author, step, summary, time, SHA and push state.
- **REQ-56 — Your-edit marker:** The studio shall mark each human commit that directly follows an agent commit with "your edit".
- **REQ-57 — Diff:** WHEN Adam selects a commit, the studio shall show its word-level diff against its parent, with front matter as field rows.
- **REQ-58 — Compare two:** WHEN Adam shift-clicks a second commit, the studio shall show the diff between the two commits.
- **REQ-59 — Restore:** WHEN Adam restores a version, the studio shall write that version as a new human commit with the message `Restore <sha>`.
- **REQ-60 — History filters:** The studio shall filter History by All, Agent and Human.

### Finish

- **REQ-61 — Title field:** The studio shall show an editable title in Finish with "Suggest with Clio".
- **REQ-62 — Field suggestions:** WHEN Adam clicks "Suggest with Clio" on a field, the studio shall show Clio's proposal as a field suggestion.
- **REQ-63 — Description count:** IF the description exceeds 160 characters, THEN the studio shall warn beside the field.
- **REQ-64 — Excerpt field:** The studio shall show an optional excerpt field with a blog list preview cut off after 2 lines.
- **REQ-65 — Tags field:** The studio shall offer tags from the tag list, and accept a term not on the list as a "new" tag.
- **REQ-66 — Missing tag list:** IF the tag list is missing, THEN the studio shall accept every tag as new and say so.
- **REQ-67 — Upload through the server:** WHEN Adam adds an image, the studio server shall upload it to the remote `MEDIA` bucket with `wrangler r2 object put --remote` on Adam's existing Wrangler login, and return its key.
- **REQ-68 — Upload limits:** IF an image isn't JPEG, PNG or WebP, or exceeds 20 MB, THEN the studio shall reject it with the reason.
- **REQ-69 — Undersized image:** IF an image is smaller than 2400×1260 or not 1.91:1, THEN the studio shall warn with a crop preview.
- **REQ-70 — Upload not set up:** IF `wrangler` isn't logged in, THEN the studio shall show that image upload isn't set up and name the fix, `npx wrangler login`.
- **REQ-71 — Alt text:** WHEN an image upload completes, the studio shall move focus to its alt text field.
- **REQ-72 — Preflight:** The studio shall run the preflight rows in [Preflight rows](ux-epic-writing-studio/EXPERIENCE.md#preflight-rows) and block Publish only on a fail.

### Publish

- **REQ-73 — Publish:** WHEN Adam confirms Publish, the studio shall commit `stage: published` with `publishedAt`, push, and mark the PR ready.
- **REQ-74 — Publish progress:** IF a Publish step fails, THEN the studio shall show the reason on that step with Retry.

### Codex

- **REQ-75 — Codex blocked before proof:** IF an agent is set to Codex and no secrets proof has passed for the current Codex version, macOS version, launch config, attack suite and that agent's model, THEN the studio shall show an error on its turn and send nothing.
- **REQ-76 — Secrets proof:** The secrets proof shall show that Codex can't read `.dev.vars*`, `.env*` or `.wrangler/` anywhere on disk, the whole worktree, or `~/.config/adamslaker.dev/`, through file reads or shell commands.

### Outside agents, slug and site

- **REQ-77 — Outside agent guide:** The repo shall hold an outside agent guide that states the folder, files, stage and trailers, including `Studio-Post`, for a seed or a draft.
- **REQ-78 — blog-router writes posts:** WHEN `blog-router` saves an idea or a draft, `blog-router` shall write it into a post folder by the outside agent guide.
- **REQ-79 — Outside commits:** IF a commit in a post folder has no trailers, THEN the studio shall show it as "Outside studio" with its git author.
- **REQ-80 — Slug lock:** WHEN `/start-writing` runs, `start-writing` shall offer a slug from the shaped title and rename the folder on main first.
- **REQ-81 — Studio never renames:** The studio shall never rename a post folder.
- **REQ-82 — Draft stage:** The posts schema shall accept `draft` as a stage between `ready` and `published`.
- **REQ-83 — Excerpt on the blog list:** The blog list shall show a post's `excerpt`, and show `description` when `excerpt` is empty.
- **REQ-84 — Meta description:** The post page shall build its meta description from `description`.
- **REQ-94 — Excerpt in feeds:** The RSS feed and `llms.txt` shall show a post's `excerpt`, and show `description` when `excerpt` is empty.

### Accessibility

- **REQ-85 — Keyboard:** The studio shall make every action reachable by keyboard, with the shortcuts in [Accessibility](ux-epic-writing-studio/EXPERIENCE.md#accessibility).
- **REQ-86 — Announcements:** The studio shall announce a completed agent reply once, through a polite live region.
- **REQ-87 — Color plus name:** The studio shall pair every author and status color with a name or an icon.

### Measurement

- **REQ-88 (OKR-1) — Publish trailer:** WHEN the studio commits a publish, the studio shall add `Studio-Step: publish` to that commit.
- **REQ-89 (OKR-2, OKR-3) — Trailer report:** The learning skills shall report trailer coverage and human-after-agent commits per post from `git log --no-merges`.

### Decisions from Adam (2026-12-28)

- **REQ-90 — Empty title fails:** IF the title is empty, THEN the preflight shall fail the Title row.
- **REQ-91 — Broken link fails:** IF a local or outside link returns 404 or 410, or its host doesn't resolve, THEN the preflight shall fail the Links row.
- **REQ-92 — Uncheckable link warns:** IF a link check is refused or times out, THEN the preflight shall warn on the Links row without blocking Publish.
- **REQ-93 — New tags join the list:** WHEN a post carries a tag not on the tag list, `finish-writing` shall add the tag to the list in a normal commit.

### Decisions from Adam (2026-12-29, from the epic technical design)

- **REQ-95 — No empty commits:** IF a step change has nothing to save, THEN the studio shall make no commit and carry the new step in the `Studio-Step` trailer of the post's next save.
- **REQ-96 — Post and setting trailers:** The studio shall add `Studio-Post: <slug>` to every studio commit, and `Studio-Setting: <provider/model · effort>` to every agent commit.
- **REQ-97 — Merge commits only:** Blog PRs shall merge only with merge commits, and the studio shall never rebase a `blog/<slug>` branch.
- **REQ-98 — Codex runs toolless:** The studio shall give Codex agents no tools, and shall inline the voice files into the Codex prompt.
- **REQ-99 — Codex on macOS only:** IF the studio runs on an OS other than macOS, THEN the Codex provider shall refuse every turn.
- **REQ-100 — Overrides follow Adam:** WHEN `/start-writing` creates a worktree, `start-writing` shall copy `~/.config/adamslaker.dev/agents.json`, when it exists, to the worktree's `.studio/agents.json`.
- **REQ-101 — Studio route:** The studio shall serve its page at `/studio`, only under `astro dev`.
- **REQ-102 — Old studio page removed:** This epic shall remove the EmDash Writing Studio plugin page and its hand-off flow.

## Story Coverage Matrix

From the PRD's Chunky story slice map and its 100% coverage matrix.

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **1** (ST-1, done) | Outside agents plant posts; `/start-writing` locks the slug; the site accepts `draft` and shows the excerpt | REQ-77, REQ-78, REQ-80, REQ-82, REQ-83, REQ-84, REQ-89, REQ-94, REQ-100 | INV-10 | OKR-2, OKR-3 |
| **2** (ST-2) | The studio at `/studio` lists every post, pins this worktree's post, opens every other post read-only | REQ-01 to REQ-08, REQ-29, REQ-79, REQ-87, REQ-101 | INV-4 | – |
| **3** (ST-3) | Seed edits save as human commits on a draft PR; step changes push; every git, gh and disk failure is handled | REQ-09, REQ-10, REQ-12, REQ-14 to REQ-28, REQ-30 to REQ-35, REQ-81, REQ-85, REQ-95, REQ-96, REQ-97 | INV-1, INV-2, INV-5, INV-6 | OKR-2 |
| **4** (ST-4) | Clio and the Skeptic shape; the Drafter writes rounds as agent commits; the panel comments; settings and the send notice show | REQ-13, REQ-36 to REQ-43, REQ-49 to REQ-54, REQ-75, REQ-86 | INV-3, INV-8, INV-9 | – |
| **5** (ST-5) | Revise on selected text with suggestion cards; History lists, diffs, compares and restores | REQ-44 to REQ-48, REQ-55 to REQ-60 | – | OKR-3 |
| **6** (ST-6) | Finish fields, Clio suggestions, tags, image upload, preflight; Publish commits, pushes, marks the PR ready; the old EmDash studio page is removed | REQ-11, REQ-61 to REQ-74, REQ-88, REQ-90 to REQ-93, REQ-102 | INV-7 | OKR-1 |
| **7** (ST-7) | The secrets proof harness, launch config and stamp; an agent set to Codex runs toolless; Adam runs `npm run proof:codex` and one real Codex turn | REQ-76, REQ-98, REQ-99 | – | – |

## Done when

- Adam takes one post from Seed to a merged Publish in the studio, and its publish commit on main carries `Studio-Step: publish` (OKR-1, REQ-88).
- `npm run trailer-report` on main reports `Studio-Author` coverage of 90% or more for `posts/` since the epic landed (OKR-2), and at least one human-after-agent commit for every published studio post (OKR-3).
- `npm run build` passes `check-no-studio`, and the production site renders only `stage: published` posts (INV-6, INV-10).
- No commit on a `blog/<slug>` branch was amended, reset, rebased or force-pushed, and every studio commit touches only its post folder (INV-1, INV-5).
- `npm run proof:codex` has passed on Adam's laptop, and one agent set to Codex has replied in the studio (INV-9, REQ-76).
- The EmDash Writing Studio page and its hand-off flow are gone (REQ-102).

## Boundaries

- Non-goal: removing EmDash, its worker, cron and D1 (slice 3).
- Non-goal: a light theme, scheduling (`publishAt`), the "How this post was written" page, the studio as its own app, tag pages, git-notes attribution.
- Non-goal: migrating `digital-garden/`, `blog-drafts/` and `blog-finals/` into post folders (slice 3).
- Touch point: `.github/workflows/auto-merge.yml` — merges blog PRs with merge commits; this epic relies on it and does not change it.
- Touch point: `heroUrl()` still points at the EmDash media route; slice 3 adds a public route for R2 keys.

## References

- prd — _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md, section Chunky story slice map
- architecture — _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md, section Story seam contracts
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md

## Notes

- Decision (2026-12-29): the story split is the PRD's Chunky story slice map taken verbatim; ST-1 to ST-7 are entries 1 to 7, in that build order.
- Decision (2026-12-29): ST-1 shipped in PR #92 and is recorded done; its build plan moved beside its entry.
- Decision (2026-12-29): the PRD's `KR-1` to `KR-3` are written `OKR-1` to `OKR-3` here, because the ticket tools read only `OKR-N` ids.
- Decision (2026-12-29): entry 1 claims no `okrs`, because its frozen build plan names the PRD's `KR-2` and `KR-3`; REQ-89 still traces OKR-2 and OKR-3 to it.
- Decision (2026-12-29): the spec lint warnings on this file (long clauses, two `shall`s) sit on verbatim PRD lines and are kept; the stories split those lines into atomic clauses.
- Decision (2026-12-29): ST-7 builds unattended up to its acceptance gate, then parks for Adam to run `npm run proof:codex` and one real Codex turn. It is last in build order so the operator step doesn't hold up ST-5 and ST-6, though it needs only ST-4.
- Decision (2026-12-29): `_bmad-output/epic-writing-studio/` is the earlier, finished EmDash-backed studio epic (all three stories done, retrospective written). It is not this epic's home and stays as it is.
- Decision (2026-12-29): REQ-90 and REQ-91 (Adam, 2026-12-28) replace the `[ASSUMPTION]` Title and Links rows of EXPERIENCE.md's Preflight rows table: an empty title fails, and local and outside links are both checked.
