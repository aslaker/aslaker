---
title: "Writing Studio, git-backed: epic PRD"
template: prd-epic
label: "Epic PRD"
version: 1.2.0
status: draft
created: "2026-12-28"
updated: "2026-12-29"
sources:
  - ../ux-epic-writing-studio/ux-epic-writing-studio.md
  - ../ux-epic-writing-studio/EXPERIENCE.md
  - ../ux-epic-writing-studio/DESIGN.md
  - ../ux-epic-writing-studio/claude-design-brief.md
  - ../ux-epic-writing-studio/mockups/
  - ../../brainstorm-edit-production-content-locally/brainstorm-edit-production-content-locally.md
  - ../../brainstorm-edit-production-content-locally/loose-ends.md
  - ../../plan-blog-from-files.md
  - ../../deferred-work.md
  - ../arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - src/lib/posts.ts
  - src/lib/blog.ts
---

# Writing Studio, git-backed: epic PRD

## Table of Contents

- [Context](#context) — problem, out of scope, key results, shared nouns
- [Invariants](#invariants) — path scope, trailers, human-first gate, one writable post, Codex gate
- [Journeys and flows](#journeys-and-flows) — seed to publish, Duet draft, read-only post, early merge, restore, Codex switch
- [Rules, edge cases and failure modes](#rules-edge-cases-and-failure-modes) — step gates, git and PR failures, agent failures, uploads
- [Requirements](#requirements) — REQ-01 to REQ-102, grouped by surface
- [Instrumentation](#instrumentation) — how each key result is read from git
- [Seams](#seams) — Agent SDK, Codex, git, gh, R2, site build, skills
- [Product specifics](#product-specifics) — what the agents must never do
- [Chunky story slice map](#chunky-story-slice-map) — seven stories and the coverage matrix
- [Open questions](#open-questions) — all resolved: tags, rebase, excerpt feeds, working folder, route, first save, Codex proof
- [Assumptions](#assumptions)

## Context

**Problem.** Adam writes adamslaker.dev alone, on his laptop, with agents on his local Claude Code login. Slice 1 moved the blog to `posts/<slug>/post.md`. The Writing Studio is still an EmDash plugin that hands posts to EmDash, so a new post is copied into `posts/` by hand, and the agent-to-human edit history that teaches the agents his voice is lost. This epic is slice 2 of taking EmDash off the site: a dev-only Writing Studio that edits the post folder directly, saves every change as a labeled commit, and publishes by merging a PR. Its UX is settled and approved in the [epic UX](../ux-epic-writing-studio/ux-epic-writing-studio.md), [EXPERIENCE.md](../ux-epic-writing-studio/EXPERIENCE.md) and [DESIGN.md](../ux-epic-writing-studio/DESIGN.md); this PRD does not restate copy, layout or tokens from them.

**Who.** One person, Adam, in a desktop browser at least 1024px wide, under `astro dev`. Outside agents (for example Claude Duet through `blog-router`) plant seeds and hand over drafts.

**Out of scope for this epic.** Removing EmDash, its worker, cron and D1 (slice 3); this epic does remove the old EmDash Writing Studio page (REQ-102). A light theme. Scheduling (`publishAt`). The "How this post was written" page. The studio as its own app. Tag pages on the site. Git-notes attribution for mixed commits. The EmDash demo-site lab (parked until the first $49 LocalTech Labs client). Migrating `digital-garden/`, `blog-drafts/` and `blog-finals/` into post folders (slice 3).

**Key results.** Adam accepted these bands and the 90-day window on 2026-12-28.

| KR | Measure | Passable | Good | Excellent | How production measures it |
|---|---|---|---|---|---|
| **KR-1 — Posts written in the studio** | Published posts whose publish commit carries `Studio-Step: publish` | 1 within 90 days of the epic landing on main | 2 | 3 or more | `git log` on main over `posts/*/post.md` (REQ-88) |
| **KR-2 — Labeled history** | Share of non-merge commits touching `posts/` on main, since the epic landed, that carry a `Studio-Author` trailer | 90% | 98% | 100% | `git log --no-merges --format=%(trailers)` over `posts/` (REQ-89) |
| **KR-3 — Learning signal per post** | Published studio posts with at least one human commit directly after an agent commit (a pass-or-fail target) | Every published studio post | Every published studio post | Every published studio post | History drawer "your edit" markers and `git log` (REQ-89) |

**Shared nouns** (used verbatim below):

| Noun | Meaning |
|---|---|
| studio | The dev-only Writing Studio page at `/studio` and its local server |
| post folder | `posts/<slug>/`, holding `post.md`, and optionally `seed.md` and `notes.md` |
| this worktree's post | The post whose slug matches the current `blog/<slug>` branch |
| read-only post | Any post that is not this worktree's post |
| stage | The `stage` front matter field: `seed`, `growing`, `ready`, `draft`, `published` |
| step | Seed, Shape, Draft, Revise, Finish, Publish. Recorded only in the `Studio-Step` trailer |
| save | A commit of the post folder only |
| working folder | `.studio/`, gitignored, in each worktree: buffered edits, a waiting step, personal agent overrides |
| step change | Adam's click on "Move to <step> →" or on an earlier step in the stepper |
| Sync | An explicit push of the branch |
| studio commit | A commit the studio makes, with trailers |
| trailers | `Studio-Author` (`agent` or `human`), `Studio-Step` and `Studio-Post: <slug>` on every studio commit; `Studio-Agent` and `Studio-Setting: <provider/model · effort>` on agent commits |
| draft PR | The GitHub pull request for `blog/<slug>`, opened as a draft |
| save badge | The top-bar line that always shows where a save goes, with its 13 states |
| agent | The Drafter, Clio, the Editor or the Skeptic |
| agent setting | `provider/model · effort` for one agent |
| provider | `claude` (Agent SDK, local Claude Code login) or `codex` (local Codex login) |
| suggestion card | An agent reply in Revise, on selected text, with Accept, Edit and Dismiss |
| field suggestion | Clio's proposal for one Finish field, with Accept and Dismiss |
| preflight | The Finish checklist; only a fail blocks Publish |
| tag list | The controlled tag list file outside `posts/` |
| outside agent guide | The written guide that tells any agent how to plant a seed or hand over a draft |
| secrets proof | `npm run proof:codex`, the local run that shows Codex can't read local secrets; it passes for one Codex version, macOS version, launch config, attack suite and set of models |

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

## Journeys and flows

```mermaid
stateDiagram-v2
    [*] --> Seed: stage seed or growing
    [*] --> Draft: stage ready
    [*] --> Revise: stage draft or published
    Seed --> Shape: seed not empty
    Shape --> Draft: title, point, audience set
    Draft --> Revise: a draft exists, nothing streaming
    Revise --> Finish: post.md has text
    Finish --> Publish: no preflight fail, no upload running
    Publish --> [*]: PR ready, auto-merge
    Shape --> Seed: back
    Draft --> Shape: back
    Revise --> Draft: back (full redraft)
    Finish --> Revise: back
```
*Every arrow is a step change that commits pending edits and pushes, except Finish → Publish, which only commits. A step change with nothing to save makes no commit; the step waits in `.studio/step/<slug>.json` until the next save carries it in `Studio-Step` (REQ-95). A back move never lowers the stage (REQ-14).*

### UJ-1 — Adam turns a Duet seed into a published post

1. In a Duet conversation Adam says "plant this". `blog-router` writes `posts/agent-hoarding/seed.md` with `stage: seed` and the trailers `Studio-Author: agent`, `Studio-Agent: duet`, and auto-merges it. (REQ-77, REQ-78)
2. He runs `/start-writing agent-hoarding`. It offers a slug from the seed, renames the folder on main, locks the slug, creates `blog/agent-hoarding` and opens the studio. (REQ-80, REQ-81)
3. The post list pins "This worktree: agent-hoarding" and opens it at Seed, with "Planted by Duet · 2 days ago". (REQ-01, REQ-02, REQ-07, REQ-08)
4. He adds two notes and presses ⌘S. With no open PR for the branch, the save pushes once and opens draft PR #97, and the badge reads `blog/agent-hoarding · draft PR #97 · up to date`. (REQ-15, REQ-19, REQ-27)
5. "Move to Shape →" pushes. Clio proposes titles and the Skeptic proposes the point and audience. He edits the point, accepts a title and moves to Draft. (REQ-10, REQ-12, REQ-14, REQ-36)
6. **Value moment:** the Drafter writes v1 in his voice while Clio, the Editor and the Skeptic comment beside it. He steers twice ("tighten the intro", "Skeptic is right, cut section 3"); each round is one agent commit, v1 to v3 on the version strip. (REQ-37, REQ-38, REQ-42, REQ-50, REQ-54)
7. In Revise he rewrites most of the intro himself, selects one paragraph and asks the Skeptic. His unsaved edits are committed as human first. He accepts the card with his own edit, which makes two commits. (REQ-43, REQ-44, REQ-47, INV-3)
8. In Finish he checks the title, writes the description, takes Clio's excerpt, picks tags, uploads a hero, writes alt text, and passes the preflight. "Move to Publish →" saves the fields as one commit, without a push. (REQ-11, REQ-61 to REQ-72)
9. **Resolution:** he confirms Publish. The studio sets `stage: published` and `publishedAt`, pushes and marks PR #97 ready. Auto-merge merges it and Cloudflare deploys. (REQ-73, REQ-74)

### UJ-2 — Adam edits a full draft Duet handed over

1. `blog-router` writes `posts/<slug>/post.md` with `stage: draft` and the trailers. (REQ-78)
2. `/start-writing <slug>` opens the post at Revise. History labels the first commit "Duet". (REQ-08, REQ-55)
3. His edits after the Duet commit carry the "your edit" marker: the learning signal for an outside draft. (REQ-56)

### UJ-3 — Adam looks at a post from another worktree

1. On `blog/agent-hoarding` he clicks "attention-is-the-currency-now" in the post list.
2. The workspace opens read-only: the editor can't be edited, agent actions are disabled, History works. (REQ-03, REQ-29)
3. The badge reads `Read-only · this worktree is for agent-hoarding`, and its popover copies `/start-writing attention-is-the-currency-now`. (REQ-04)
- Alternate: on a branch that isn't `blog/<slug>`, every post is read-only and the badge says `Read-only · on <branch>, not blog/<slug>`. (REQ-29)

### UJ-4 — The draft PR merged before the post was final

1. Adam marked the draft PR ready to get the hidden `draft` post onto main, and it merged. (INV-10)
2. The badge reads `PR #97 merged · next save opens a new draft PR`. (REQ-33)
3. His next save pushes and opens a new draft PR from the same branch, with no rebase: blog PRs merge only with merge commits, so the branch's commits are already on main. (REQ-33, REQ-97, INV-5)

### UJ-5 — Adam restores an earlier version

1. He opens History with `H`, filters to Agent, and selects v2. The prose diff highlights changed words; front matter changes show as field rows. (REQ-55, REQ-57, REQ-60)
2. He shift-clicks v3 to compare the two. (REQ-58)
3. "Restore this version" writes v2 as a new human commit, `Restore <sha>`. Nothing is rewritten. (REQ-59, INV-5)

### UJ-6 — Adam moves the Skeptic to Codex

1. He sets the Skeptic to `codex/<model> · high` in his personal settings overrides. No restart. (REQ-49)
2. Before the secrets proof passes for this Codex version, macOS version, launch config, attack suite and model, the Skeptic's next turn shows an error naming `npm run proof:codex` and nothing is sent; the other agents reply. (REQ-75, INV-9)
3. After Adam runs `npm run proof:codex` and it passes, the Skeptic starts a new conversation on Codex, its replies show the new setting, and the send notice reads "Sends this post to Anthropic and OpenAI with your Claude Code and Codex logins". (REQ-50, REQ-51, REQ-52, REQ-54, REQ-76)

## Rules, edge cases and failure modes

| Case | What the studio does | REQ |
|---|---|---|
| Forward gate not met | Disables the forward button, shows the gate inline, and shows it as a tooltip on the future step | REQ-12 |
| Reply streaming | Disables every step change until the reply ends or is stopped | REQ-13 |
| Post with no studio commits | Enters at the step its stage points to: seed or growing → Seed, ready → Draft, draft or published → Revise | REQ-08 |
| Front matter doesn't parse or has an unknown stage | Keeps the row with an inline error; opening it shows the raw file read-only | REQ-05 |
| `posts/` can't be read | Shows an inline error with Retry; never shows stale rows as current | REQ-06 |
| Push fails (offline, no credentials) | Keeps the commit local, badge `Saved locally · push failed` with Retry; the step change still completes | REQ-21 |
| `gh` not logged in | Commits; the PR doesn't open; badge names `gh auth login` with Retry | REQ-22 |
| Offline | Commits locally; retries push and PR on reconnect and on window focus | REQ-23 |
| Rebase in progress, merge conflict, detached HEAD | Blocks saves, gives the reason and fix, keeps edits in the tab, offers Retry | REQ-24 |
| Not a git worktree | Blocks saves with `Can't save · not a git worktree` | REQ-25 |
| `post.md` changed on disk, no unsaved edits | Reloads and says "Reloaded: the file changed outside the studio" | REQ-30 |
| `post.md` changed on disk, unsaved edits | Asks "Keep mine" or "Load theirs" | REQ-31 |
| Save with no open PR for the branch | Pushes once and opens the draft PR | REQ-19 |
| PR merged early | Next save pushes and opens a new draft PR from the same branch; no rebase | REQ-33, REQ-97 |
| Step change with nothing to save | No commit; the step waits in `.studio/step/<slug>.json` until the next save carries it | REQ-09, REQ-95 |
| Back move from a later stage (for example Revise → Draft on a published post) | The stage stays where it is; a back move never lowers it | REQ-14 |
| Published post opened | Banner: saving changes the live post once the PR merges; stage stays `published` | REQ-34 |
| Leaving with unsaved edits | Asks first | REQ-17 |
| Studio crash | Buffered edits restore on next open | REQ-16 |
| Typing stops for 2 minutes with unsaved edits | Commits them as human, without a push | REQ-18 |
| Agent fails | Error on that agent's turn; other replies stay; no commit for a failed Drafter round | REQ-40 |
| Drafter stopped | Streamed text shows but isn't written; "Keep this partial draft" makes one agent commit marked stopped | REQ-39 |
| Agent setting wrong (unparsable file, unknown provider or model, missing login) | Error names the file and problem; nothing sent for that agent; no fallback; Retry rereads | REQ-53, INV-8 |
| Agent set to Codex with no matching secrets proof (none yet, or Codex, macOS, launch config, attack suite or model changed since) | Error on that agent's turn naming `npm run proof:codex`; nothing sent | REQ-75 |
| Agent set to Codex on an OS other than macOS | Codex refuses; error on that agent's turn; nothing sent | REQ-99 |
| Suggestion card text changed underneath | Marks the card "Text changed"; only Dismiss is offered | REQ-45 |
| Tag not on the tag list | "new" pill; preflight warns, doesn't block | REQ-65, REQ-72 |
| Tag list missing | Field works; every tag is new | REQ-66 |
| Post with no tags | Preflight fail; blocks Publish | REQ-72 |
| Empty title | Preflight fail; blocks Publish | REQ-90 |
| Link returns 404 or 410, or its host doesn't resolve (local or outside) | Preflight fail; blocks Publish | REQ-91 |
| Link check refused or timed out (for example LinkedIn's status 999) | Preflight warns; doesn't block | REQ-92 |
| Image wrong type or too large | Rejects with the reason and the limit | REQ-68 |
| Image below 2400×1260 or not 1.91:1 | Warns with a crop preview; doesn't block | REQ-69 |
| wrangler not logged in | "Image upload isn't set up: run `npx wrangler login`" | REQ-70 |
| Upload running | Progress bar, Cancel, other edits stay possible; blocks Finish → Publish | REQ-12 |
| Publish step fails (commit, push, mark ready, checks) | That row shows the reason and Retry | REQ-74 |
| Commit without trailers | History and the list show "Outside studio · <git author>" | REQ-79 |

## Requirements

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
- **REQ-27 — Badge states:** The save badge shall show exactly one of the 13 states in [Save badge states](../ux-epic-writing-studio/EXPERIENCE.md#save-badge-states).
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
- **REQ-72 — Preflight:** The studio shall run the preflight rows in [Preflight rows](../ux-epic-writing-studio/EXPERIENCE.md#preflight-rows) and block Publish only on a fail.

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

- **REQ-85 — Keyboard:** The studio shall make every action reachable by keyboard, with the shortcuts in [Accessibility](../ux-epic-writing-studio/EXPERIENCE.md#accessibility).
- **REQ-86 — Announcements:** The studio shall announce a completed agent reply once, through a polite live region.
- **REQ-87 — Color plus name:** The studio shall pair every author and status color with a name or an icon.

### Measurement

- **REQ-88 (KR-1) — Publish trailer:** WHEN the studio commits a publish, the studio shall add `Studio-Step: publish` to that commit.
- **REQ-89 (KR-2, KR-3) — Trailer report:** The learning skills shall report trailer coverage and human-after-agent commits per post from `git log --no-merges`.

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

## Instrumentation

| KR | Signal | Where it's read | Who reads it |
|---|---|---|---|
| KR-1 | Publish commits carrying `Studio-Step: publish` on main (REQ-88) | `git log main -- 'posts/*/post.md'` | Adam, at the 90-day check |
| KR-2 | Non-merge commits touching `posts/` with and without a `Studio-Author` trailer (REQ-89) | `git log --no-merges --format='%(trailers:key=Studio-Author)' -- posts/` | `learn-blog-finals`, every run |
| KR-3 | Human commits directly after an agent commit, per published post (REQ-56, REQ-89) | History drawer "your edit" markers; the same `git log` read | `learn-blog-finals`, and Adam in History |

No telemetry leaves the laptop. Git is the event log.

## Seams

| Other side | This epic needs | Owner | When it's unavailable |
|---|---|---|---|
| Claude Agent SDK on the local Claude Code login | Streaming turns for agents set to `claude` | Anthropic; Adam's login | That agent's turn shows the error (REQ-40, REQ-53) |
| Codex on the local Codex login, under macOS `sandbox-exec` | Toolless turns for agents set to `codex`, after a matching secrets proof | OpenAI; Adam's login; Apple for `sandbox-exec` | Codex stays disconnected (REQ-75, REQ-99) |
| git in the worktree | Commits, trailers, push, log, diff | Local | Saves block (REQ-24, REQ-25); pushes wait (REQ-21) |
| GitHub through `gh` | Draft PR, ready state, auto-merge with merge commits only (REQ-97) | GitHub; Adam's `gh` login | Commits continue; badge says "PR not opened" (REQ-22) |
| Cloudflare R2 `MEDIA` bucket through `wrangler r2 object put --remote` | Image upload, public key URLs | Cloudflare; Adam's existing Wrangler login, no new R2 token | Upload shows "run `npx wrangler login`" or the network failure (REQ-70) |
| Site build (`posts` collection, `postSchema`, `toWriting()`) | Accepts `draft`; renders `excerpt`; hides non-published posts | This repo | Not applicable; same repo, same PR |
| `check-no-studio` in `npm run build` | Fails a build that ships studio code (INV-6) | This repo | Build fails |
| `blog-router`, `start-writing`, `finish-writing` skills | Plant posts by the guide; lock the slug; copy personal agent overrides into `.studio/` (REQ-100); ship code fixes and tag list changes | This repo | Studio still edits posts already in `posts/` |
| Learning skills (`learn-blog-finals`, `synthesize-linkedin-feedback`) | Read the trailers from `git log` (REQ-89) | This repo | The learning loop falls back to `blog-drafts/` and `blog-finals/` |
| Slice 3, removing EmDash | Nothing from the studio: it moves to `/studio` and drops the EmDash page in this epic (REQ-101, REQ-102). Hero images still display through the EmDash media route until slice 3 adds a public route for R2 keys | Next epic | Not applicable to the studio |

## Product specifics

### Agents

- **Must never:** write outside this worktree's post folder (INV-1); write the post unless it is the Drafter in Draft, or Adam accepts a card (REQ-37, REQ-46); run in Revise unasked (REQ-44); fall back to another provider (INV-8); send the post to a company the send notice doesn't name (REQ-54).
- **Failure modes and fallbacks:** refusal, timeout, tool failure or a missing login all show on that agent's turn with Retry; the other agents' replies stay; a failed Drafter round makes no commit (REQ-40, REQ-41). A stopped Drafter writes nothing unless Adam keeps the partial draft (REQ-39).
- **Codex and local secrets (risk, carried from the [UX spec](../ux-epic-writing-studio/ux-epic-writing-studio.md#system-impact-and-deferred)).** Codex could read `.dev.vars` and other local secrets. Today's protection, `READ_DENY_RULES` and `readGate` in `plugins/writing-studio/src/server/agent.ts`, is specific to the Agent SDK and doesn't cover Codex. The secrets proof must cover `.dev.vars*`, `.env*` and `.wrangler/` anywhere on disk (other worktrees hold copies), the whole worktree and `~/.config/adamslaker.dev/`, for shell commands as well as file reads (REQ-76). Codex agents get no tools, and the studio inlines the voice files into their prompt (REQ-98). Codex runs on macOS only (REQ-99). The proof is keyed to the Codex version, macOS version, launch config, attack suite and model; any change disconnects Codex until `npm run proof:codex` reruns, and until then Claude is the only working provider (INV-9, REQ-75). The [architecture](../arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md#the-codex-secrets-proof-oq-9-req-76-inv-9-the-top-design-risk) holds the four layers and checks.
- **Eval gate:** none to ship. The learning loop is the eval: KR-3 shows whether Adam's edits after agent commits are captured. [ASSUMPTION]

## Chunky story slice map

| Story | Outcome | Journey beats |
|---|---|---|
| **ST-1 — Outside agents plant posts** | Duet seeds and drafts land in post folders with trailers; `/start-writing` locks the slug; the site accepts `draft` and shows the excerpt | UJ-1 beats 1–2, UJ-2 beat 1 |
| **ST-2 — Post list and read-only posts** | The studio lists every post, pins this worktree's post, and opens every other post read-only | UJ-1 beat 3, UJ-3 |
| **ST-3 — Seed saved as commits on a draft PR** | Adam edits the seed, saves as human commits, gets a draft PR, and moves steps with pushes; every git, gh and disk failure is handled | UJ-1 beats 3–5, UJ-4 |
| **ST-4 — Shape and Draft with agents** | Clio and the Skeptic shape the post; the Drafter writes rounds as agent commits; the panel comments; settings and the send notice show | UJ-1 beats 5–6 |
| **ST-5 — Revise and History** | Adam revises, asks about selections, takes suggestion cards, and reads, compares and restores versions | UJ-1 beat 7, UJ-2 beats 2–3, UJ-5 |
| **ST-6 — Finish and Publish** | Finish fields, Clio suggestions, tags, image upload and preflight; Publish commits, pushes and marks the PR ready | UJ-1 beats 8–9 |
| **ST-7 — Codex behind the secrets proof** | The secrets proof harness, launch config and stamp are built; an agent set to Codex runs toolless on the Codex login; the story ends with Adam running `npm run proof:codex` on his laptop, followed by one real Codex turn. That run is the acceptance gate | UJ-6 |

**100% REQ coverage matrix**

| Item | Story | Item | Story | Item | Story |
|---|---|---|---|---|---|
| REQ-01 | ST-2 | REQ-30 | ST-3 | REQ-59 | ST-5 |
| REQ-02 | ST-2 | REQ-31 | ST-3 | REQ-60 | ST-5 |
| REQ-03 | ST-2 | REQ-32 | ST-3 | REQ-61 | ST-6 |
| REQ-04 | ST-2 | REQ-33 | ST-3 | REQ-62 | ST-6 |
| REQ-05 | ST-2 | REQ-34 | ST-3 | REQ-63 | ST-6 |
| REQ-06 | ST-2 | REQ-35 | ST-3 | REQ-64 | ST-6 |
| REQ-07 | ST-2 | REQ-36 | ST-4 | REQ-65 | ST-6 |
| REQ-08 | ST-2 | REQ-37 | ST-4 | REQ-66 | ST-6 |
| REQ-09 | ST-3 | REQ-38 | ST-4 | REQ-67 | ST-6 |
| REQ-10 | ST-3 | REQ-39 | ST-4 | REQ-68 | ST-6 |
| REQ-11 | ST-6 | REQ-40 | ST-4 | REQ-69 | ST-6 |
| REQ-12 | ST-3 | REQ-41 | ST-4 | REQ-70 | ST-6 |
| REQ-13 | ST-4 | REQ-42 | ST-4 | REQ-71 | ST-6 |
| REQ-14 | ST-3 | REQ-43 | ST-4 | REQ-72 | ST-6 |
| REQ-15 | ST-3 | REQ-44 | ST-5 | REQ-73 | ST-6 |
| REQ-16 | ST-3 | REQ-45 | ST-5 | REQ-74 | ST-6 |
| REQ-17 | ST-3 | REQ-46 | ST-5 | REQ-75 | ST-4 |
| REQ-18 | ST-3 | REQ-47 | ST-5 | REQ-76 | ST-7 |
| REQ-19 | ST-3 | REQ-48 | ST-5 | REQ-77 | ST-1 |
| REQ-20 | ST-3 | REQ-49 | ST-4 | REQ-78 | ST-1 |
| REQ-21 | ST-3 | REQ-50 | ST-4 | REQ-79 | ST-2 |
| REQ-22 | ST-3 | REQ-51 | ST-4 | REQ-80 | ST-1 |
| REQ-23 | ST-3 | REQ-52 | ST-4 | REQ-81 | ST-3 |
| REQ-24 | ST-3 | REQ-53 | ST-4 | REQ-82 | ST-1 |
| REQ-25 | ST-3 | REQ-54 | ST-4 | REQ-83 | ST-1 |
| REQ-26 | ST-3 | REQ-55 | ST-5 | REQ-84 | ST-1 |
| REQ-27 | ST-3 | REQ-56 | ST-5 | REQ-85 | ST-3 |
| REQ-28 | ST-3 | REQ-57 | ST-5 | REQ-86 | ST-4 |
| REQ-29 | ST-2 | REQ-58 | ST-5 | REQ-87 | ST-2 |
| REQ-88 (KR-1) | ST-6 | REQ-89 (KR-2, KR-3) | ST-1 | INV-1 | ST-3 |
| REQ-90 | ST-6 | REQ-91 | ST-6 | REQ-92 | ST-6 |
| REQ-93 | ST-6 | REQ-94 | ST-1 | REQ-95 | ST-3 |
| REQ-96 | ST-3 | REQ-97 | ST-3 | REQ-98 | ST-7 |
| REQ-99 | ST-7 | REQ-100 | ST-1 | REQ-101 | ST-2 |
| REQ-102 | ST-6 | | | | |
| INV-2 | ST-3 | INV-3 | ST-4 | INV-4 | ST-2 |
| INV-5 | ST-3 | INV-6 | ST-3 | INV-7 | ST-6 |
| INV-8 | ST-4 | INV-9 | ST-4 | INV-10 | ST-1 |

Every REQ, KR measurement and INV has one owning story; none is uncovered. ST-1 is independent of the studio and can ship first; ST-3 is the spine ST-4 to ST-6 build on; ST-7 can run in parallel once ST-4 lands.

## Open questions

| ID | Question | Owner | Needed by | Blocks |
|---|---|---|---|---|
| **OQ-1 — Tags slice** | Resolved 2026-12-28: tags ship in slice 2 with the studio; tag pages wait for slice 3. `finish-writing` adds new tags to the tag list in a normal commit (REQ-93). | Adam | Done | None |
| **OQ-2 — Rebase after early merge** | Resolved 2026-12-29: no rebase. Blog PRs merge only with merge commits, so the branch's commits are already on main; the next save opens a new draft PR from the same branch (REQ-97, architecture AD-9). | Adam | Done | None |
| **OQ-3 — Excerpt in feeds** | Resolved 2026-12-28: the RSS feed and `llms.txt` use the excerpt, and the description when the excerpt is empty (REQ-94). | Adam | Done | None |
| **OQ-4 — No timed auto-commit** | Resolved 2026-12-28: Adam wants a buffer save every few seconds and a human commit after 2 minutes idle (REQ-16, REQ-18). The UX spec still says "no timed auto-commit"; Sally updates EXPERIENCE.md. | Adam | Done | None |
| **OQ-5 — One working folder** | Resolved 2026-12-29: one folder, `.studio/`, already gitignored (REQ-16, REQ-49, architecture AD-11). | Adam | Done | None |
| **OQ-6 — Studio route** | Resolved 2026-12-29: `/studio`, under `astro dev` only; the old EmDash page is removed in this epic (REQ-101, REQ-102, architecture AD-3). | Adam | Done | None |
| **OQ-7 — Key result bands** | Resolved 2026-12-28: Adam accepted the KR bands and the 90-day window as proposed. | Adam | Done | None |
| **OQ-8 — First save versus "1 unpushed"** | Resolved 2026-12-29: a save on a branch with no open PR pushes once and opens the draft PR; the badge then reads `draft PR #97 · up to date` (REQ-19, architecture AD-8). | Adam | Done | None |
| **OQ-9 — Secrets proof form** | Resolved 2026-12-29: `npm run proof:codex`, a local run on Adam's laptop, writes a stamp keyed to the Codex version, macOS version, launch config, attack suite and models; the studio checks it before every Codex turn, and any change disconnects Codex until it reruns (REQ-75, REQ-76, INV-9, architecture AD-14, AD-15). | Adam | Done | None |
| **OQ-10 — Preflight edge rows** | Resolved 2026-12-28: an empty title fails; local and outside links are checked, a confirmed broken link fails, and an uncheckable link warns (REQ-90 to REQ-92). | Adam | Done | None |
| **OQ-11 — Upload limits** | Resolved 2026-12-28: JPEG, PNG and WebP up to 20 MB, as proposed (REQ-68). | Adam | Done | None |

**For slice 3 (removing EmDash):** add a new public route (or domain) for R2 keys, because `heroUrl()` points at the EmDash media route (`/_emdash/api/media/file/<key>`); remove the worker extension, cron, D1 and admin; migrate `digital-garden/`, `blog-drafts/` and `blog-finals/` into post folders; update the `sync-readme`, `seo` and `blog-router` skills that still describe EmDash ([deferred-work.md](../../deferred-work.md)); retire `docs/plans/2026-12-07-emdash-blog.md` and the EmDash lines in `CLAUDE.md`.

## Assumptions

- The buffer save runs every 5 seconds, for "every few seconds" (REQ-16).
- No eval gate to ship the agents; the learning loop stands in for one.
- Adam keeps using macOS for the studio; a Linux or Windows laptop would need a new OS read deny and a new secrets proof.
- One epic holds the studio and its small site and skill changes, because ST-1's changes exist only to feed the studio; split ST-1 out if it ships on its own schedule.
