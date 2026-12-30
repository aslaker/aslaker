---
title: 'ST-5: Revise and History'
type: feature
ticket: '5'
created: '2026-12-30'
status: done
baseline_revision: '75ceecebc789d65b71832502a5ff7a72a95dc977'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/epic-git-backed-writing-studio/tickets/story-revise-and-history.md
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Revise.dc.html
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/ReviseNarrow.dc.html
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/History.dc.html
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Main.dc.html
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Traces:** REQ-44, REQ-45, REQ-46, REQ-47, REQ-48, REQ-55, REQ-56, REQ-57, REQ-58, REQ-59, REQ-60, REQ-54.1, REQ-12.4, REQ-50.1, REQ-85.3, REQ-85.4, REQ-29.3, INV-1, INV-2, INV-3, INV-5, OKR-3

**Problem:** In Revise, `/studio` has an editor but no way to ask an agent, and the History drawer is an empty placeholder.

**Approach:** Selecting text in Revise offers the Editor, the Skeptic and the Drafter. A reply is a suggestion card beside the text; accepting it makes an agent commit, and accepting it edited adds a human commit. The History drawer lists the post's commits, marks "your edit", and diffs, compares and restores them through the ST-3 git port.

## Boundaries & Constraints

**Always:**
- INV-1: IF a studio commit would include a path outside this worktree's post folder, THEN the studio shall refuse the commit.
- INV-2: The studio shall add `Studio-Author` and `Studio-Step` trailers to every studio commit (and `Studio-Post`; agent commits also `Studio-Agent` and `Studio-Setting`).
- INV-3: IF unsaved human edits exist when an agent action starts, THEN the studio shall commit those edits as human before the agent runs. Accepting a card is an agent action too.
- INV-5: The studio shall never amend, reset or force-push a commit. Restore writes a new commit through the git port and never resets, reverts or amends.
- No text an agent wrote is ever labeled human, and no edit of Adam's is ever labeled agent.
- Restore is unavailable on a read-only post, on the page and on the server; viewing and comparing stay available.
- The agent runner, its lockdown and the settings from ST-4 stay as they are; Revise reuses them.
- A failure or a stop never loses text Adam typed, also in a card he is editing.

**Never:**
- Finish fields, Clio in Finish, preflight, publishing, removing `src/admin/` or the garden routes (ref 6). `codexLaunch`, the proof, spawning `codex` (ref 7).
- An agent run in Revise that isn't a question about selected text: `POST /turn` keeps refusing there.
- Break the old EmDash studio page or edit its existing tests.
- Contact GitHub or a real model from an automated test.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-44 | Nothing unasked | Enter Revise, type, wait, save; `POST /turn` in Revise | No agent runs; `/turn` answers 409 | No error expected |
| REQ-44.1 | Selection | Text selected in the editor; ⌘K | A toolbar "Ask about selection" with Ask Editor, Ask Skeptic and Ask Drafter; ⌘K moves the focus into it, Esc back to the editor | Only blanks selected: no toolbar. No selection: ⌘K says to select text first |
| REQ-44.2, INV-3 | Ask with unsaved edits | Ask Skeptic | `Save <slug> before skeptic`, human, lands before the agent runs; the card shows "Saved your edits first (<sha>)" | Stale base: 409, conflict prompt, nothing sent |
| REQ-44.3 | Reply | A finished reply | A card beside the selected text with the author, the change as a diff, the reason and the setting; it is still there after a reload | No replacement block, or more than one: an error card. Agent failure, bad setting or stop: said on the card, with Retry |
| REQ-44.3 | No change | The reply repeats the passage | "No change suggested" with the reason; only Dismiss | No error expected |
| REQ-54.1 | Notice | Hover or focus Ask Skeptic, Skeptic on Claude | "Sends this post to Anthropic with your Claude Code login", with the setting | Settings not loaded yet: the buttons are disabled |
| REQ-12.4 | Gate | Revise, empty body | "Move to Finish →" disabled, "Needs text in post.md" shown | The server refuses the same move (409) |
| REQ-46, REQ-46.1 | Accept | Accept on a card | One commit `Accept skeptic suggestion on <slug>` with `Studio-Author: agent`, `Studio-Agent: skeptic`, `Studio-Setting` (the one the card ran on); only that passage changes; the card goes | Unsaved edits, or uncommitted changes on disk, are committed as human first |
| REQ-47, REQ-47.1 | Edit, then save | Edited card text | The agent's text as an agent commit, then Adam's as a human commit `Save <slug>`, with nothing in between | Same text as the agent's: one commit. The second commit fails: the first stays, Adam's text stays visible, the error shows |
| REQ-48 | Dismiss | Dismiss | Card gone, also after a reload; no commit | No error expected |
| REQ-45, REQ-45.1 | Text under the card changes | Typed, saved or changed on disk | Card reads "Text changed" and offers only Dismiss | The server refuses to accept it (409) and commits nothing |
| REQ-45 | Text elsewhere changes | An edit above the card | Card stays usable and moves with its text | The same words elsewhere never take the card's place |
| REQ-50.1 | Setting | Any card that ran | Shows its `provider/model · effort`, also after the settings change | No setting when the setting was the error |
| REQ-55, REQ-55.1 | List | Agent, human, outside and unpushed commits | Newest first: author, step, summary, relative time, short SHA, "pushed" or "unpushed"; outside reads "Outside studio · <git author>" | Load error with Retry; none: "No commits touch `posts/<slug>/` on this branch yet." |
| REQ-56, OKR-3 | Marker | agent → human → human → agent → human | "your edit" on the first and third human commits only; the same count as `npm run trailer-report` | Outside commits never get it |
| REQ-60 | Filters | All, Agent, Human | Agent: agent commits. Human: yours and outside ones | "No commits match this filter." |
| REQ-57, REQ-57.1, REQ-57.2 | Diff | Select a commit; Markdown toggle | Changed words marked against the parent; `stage: ready → draft` row; raw Markdown diff in mono | First commit: all of it is new. Front matter that doesn't parse: shown as raw lines |
| REQ-58 | Compare | Shift-click a second commit | One diff from the older to the newer, whichever was picked first | A SHA that isn't this post's: 404 |
| REQ-59, INV-5 | Restore | Restore Drafter v2 | New human commit `Restore <short sha>`; `post.md` is byte-identical to v2; earlier commits unchanged; the editor shows it without a reload | Unsaved edits are committed as `Save <slug>` first. Nothing differs: no commit. An agent is running: 409 |
| REQ-85.3, REQ-85.4 | Keyboard | `H` outside the editor, then Esc | History opens; Esc closes it, focus returns to the History button | `H` typed in the editor or a field is text |
| REQ-29.3 | Read-only post | `H`, select, compare | Works; Restore is disabled with the reason | `POST /restore` and `/ask` answer 403 |

</intent-contract>

## Code Map

All under `plugins/writing-studio/src/`.

- `server/agents/turns.ts` -- `createTurns()` has the one-thing-at-a-time `slots`/`hold`, `check()` and `reply()` (timeout, stop, setting check, runner call). Take the slot and the "run one agent" part out for `/ask` to share; behavior and tests of turns stay. `stop()` only stops kind `turn`.
- `server/agents/roles.ts` -- `roleOf(agent, step)` throws for `revise`; `turnPrompt()` puts `message` last and `block()` escapes tags; `COMMENTER` forbids rewriting, so don't use it for cards. `agent-fixtures.ts` recognizes roles by "You are the Skeptic" etc.
- `server/agents/runner.ts`, `claude.ts`, `codex.ts`, `settings.ts` -- reuse, don't change.
- `server/saver.ts` -- `gate()`, `draft()` (the pattern for an agent commit: one `git.exclusive`, human commit for anything dirty first, `record()`), `change()`, `pushAfter()`, `gateSubject`. `record()` is the only commit path.
- `server/git.ts` -- `RULES.git.show` allows only `<sha>:posts/<slug>/post.md`; `rev-list` allows only `--count`. `REWRITES` and the `commit`/`push` rules stay. `postHistory()` walks through a folder rename but doesn't say which folder each commit used.
- `server/post-files.ts` -- `readVersion()`, `readRepo()`, `readLocal()`, `assertWritable()`. `server/local-files.ts` `writeLocal()` is the atomic write.
- `server/middleware.ts` -- `route()`, `editsFrom()`, `agents()` (the SSE response). Only routes go here.
- `shared/agents.ts` -- `agentsOf(revise)` is `[]` and must stay so; `NO_AGENTS`, `sendNotice()`, `settingText()`, names. `shared/garden.ts` -- `splitFile`, `joinFile`, `lineEnding`, `parseFrontMatter`. `shared/post.ts` -- `unmetGate("revise")` exists already (REQ-12.4), `relativeTime`, `agentName`, `STEP_NAMES`.
- `scripts/trailer-report.mjs:120-141` -- the "human after agent" rule to match.
- `app/parts.tsx` -- `History` (button, `H`, Esc and focus work; the body is a placeholder), `useEscape`, `Chip`, `Setting`, `When`, `sourceTone`, `ws-tip` tooltips. `app/Workspace.tsx` -- `OpenPost` (owns the hooks, `replying` locks the steps), `EditPost` (keyed by step). `app/AgentRail.tsx` -- always open today.
- `app/useEditing.ts` -- `withEdits()` sends unsaved edits with a request, then takes the new view, and already copes with an agent commit on top. `app/useAgents.ts` -- the pattern for streaming state; `locked` makes the editor read-only.
- `app/Editor.tsx`, `app/markdown.ts` -- CodeMirror. Its positions count a CRLF as one; `sliceDoc()` gives the file's text.
- `app/api.ts` -- `readEvents()` parses SSE. `app/studio.css` -- `ws-` classes only.
- `diff` 9.0.0 is in the tree through Astro. Its `diffWordsWithSpace`, `diffArrays` and `structuredPatch` cover what's needed.
- Checked: `git rev-list HEAD --not --remotes=origin` also excludes nested refs such as `origin/blog/x`.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `package-lock.json` -- pin `diff` 9.0.0 in `devDependencies` -- the architecture's stack.
- [x] `shared/cards.ts` (+ test) -- card and event types, `anchorOf`, `locate`, the reply parser -- pure, used by both sides.
- [x] `shared/history.ts` (+ test) -- row types, the "your edit" rule, filters, prose and raw diffs, front matter rows.
- [x] `server/git.ts`, `server/post-files.ts` (+ tests) -- `show` for the three post files at a commit or its parent; unpushed SHAs; each commit's folder; history rows; both sides of a diff.
- [x] `server/saver.ts` (+ tests) -- accept a card (one hold of the queue, one or two commits) and restore a version.
- [x] `server/agents/` -- shared slot and one-agent run out of `turns.ts`; `cards.ts` for ask, retry, accept and dismiss, and `.studio/cards/<slug>.json`; the Revise roles (+ tests on a real temp repo with the SDK stub).
- [x] `server/middleware.ts` (+ test) -- the routes below.
- [x] `app/` (+ tests) -- selection toolbar and ⌘K, cards, `useCards`, collapsed rail in Revise, `History.tsx`, styles.
- [x] `CLAUDE.md` (the `src/app/` and `server/agents/` bullets), `.claude/skills/start-writing/SKILL.md:64` -- what Revise and History do now, briefly.

**Acceptance Criteria:**
- REQ-46: WHEN a card is accepted or a version restored in a browser, the editor shall show the new text without a page reload and without a false "files changed" prompt.
- REQ-44.3: At 1024px wide, cards shall not cover the text or run off the pane, and two cards near each other shall not overlap.
- REQ-13: WHILE a card is streaming, the studio shall disable every step change, and the server shall refuse one (409).
- REQ-86: WHEN a card's reply ends, the studio shall announce it once, politely, and never per token.
- REQ-87: Added and removed words shall be told apart without color (`<ins>` and `<del>`, with their own marks).
- REQ-55: WHILE History is open, the list shall follow new commits and pushes.
- REQ-01: Existing tests shall pass; one may change only where it asserts the old placeholder or the always-open rail in Revise.

## Implementation Notes

- **Repeated words:** when its words stand in the body more than once, an anchor also records its place among the copies that share a neighbor, and how many there are, so another copy never takes the card's place. The cost: changing one such copy marks the cards on the others "Text changed", until that's undone.
- **Half-saved card:** when the agent's commit is made and Adam's fails, the card is stored as `applied`. Accepting it again can't insert the text twice, also when the suggestion contains the passage.
- **Other tabs:** `GET /cards` also returns `running`, so another tab locks its steps during an ask.
- **Editor:** text from the server now replaces only the part that differs instead of rebuilding the editor, in every step. Scroll position, cursor and undo stay.
- **Word diff:** changes with only blanks between them are one change, because word-by-word marks in a rewritten sentence couldn't be read.
- **Vite:** `diff` is in the dev server's list of prebundled packages; without it the page reloaded the first time History opened.
- **Live run (throwaway clone, local remote, `gh` stub, headless Chrome):** two real Claude turns (Skeptic and Drafter), an edited accept, filter, compare, two restores and a dismiss, with screenshots at 1440 and 1024px. The restored `post.md` was byte-identical, and earlier commits were unchanged. This was before the review patches.
- **Matrix audit:** two cells had no covering test. Added: the server's 409 for Finish without text, and the marker count against `trailer-report`.

## Plan Change Log

## Review Triage Log

### 2026-12-30 — Review pass
- verdicts: 4 findings — high 0, medium 2, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` Selecting the same range again after an ask never brings the toolbar back — only ⌘K cleared the last asked range, so a failed ask's "Select it again" didn't work; it's forgotten now once the selection is another one or empty. Test added.
  - `[medium]` `[patch]` Restoring a post with broken front matter and no `Studio-Step` records it at Seed — both commits now carry the step of the restored version's stage. Test added on both trailers.
  - `[low]` `[patch]` An unreadable cards file is noticed only after the agent has replied — it needs a file damaged by hand, but the fix is one line: read it before the gate. Test updated: nothing is committed or sent.
  - `[low]` `[reject]` "Your edit" counts more than the `trailer-report` row for a renamed post — true: History follows a rename and the report counts by folder name. OKR-3 is pass or fail and comes out the same, because the rename is itself an agent commit, so the first edit after it counts in both. The rule is the same; matching the count needs rename tracking in the report.

### 2026-12-30 — Review pass (follow-up)
- verdicts: 4 findings — high 0, medium 2, low 2, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` A card can attach to another copy of the same words — reproduced: with nine equal list lines, editing the fourth moved its card to the fifth, and a line added above moved it to the third, so Accept would have changed a line Adam never selected. The design note's "nearest" rule caused it. The anchor now keeps which copy it was and how many there were; with another number the text counts as changed. The design note is corrected, and a test covers both cases.
  - `[medium]` `[patch]` Text typed in a card loses its leave warning once the step changes — the warning depended on Revise being the step, while the text stays only in the tab. That condition is gone. Test added.
  - `[low]` `[reject]` Text typed in a card disappears when another tab accepts or dismisses that card — true, but it takes the same card open in two tabs and Adam's own click in the other one, and keeping it needs a new kind of card that exists only on the page.
  - `[low]` `[patch]` The toolbar comes back by itself after Accept — the asked selection was known by its position, which Accept changes. It's now known by its text, and a selection whose text the server replaces ends. Tests added.

## Design Notes

**Routes** (under `/__studio/posts/:slug`): `GET /cards` → `{cards}`. `POST /ask` (SSE) with `{base, files}` plus `{agent, from, text}` or `{retry: <card id>}`; events `card` (accepted for asking, with its gate SHA), `start`, `delta`, `reset`, `card` (final), then `done` or `error`. `POST /cards/:id/accept` `{base, files, edited?}` → `SaveResult`. `POST /cards/:id/dismiss`. `GET /history` → rows. `GET /diff?a&b` → `{a, b}`, each `{sha, files}` with the raw texts; without `a`, the parent of `b`. `POST /restore` `{base, files, sha}` → `SaveResult`. `POST /stop` also stops an ask.

**Labels.** The buttons read as the ticket has them: "Ask Editor", "Ask Skeptic", "Ask Drafter". There's no question field: the click is the question. Clio isn't offered.

**One ask at a time.** An ask takes the post's slot, like a turn (new kinds for ask, accept and restore), so Accept, Restore, step changes and another ask wait for it. Adam can keep typing and saving. Closing the tab counts as Stop. Limits are ST-4's: 10 minutes for the Drafter, 3 for the others.

**Conversation.** Each ask starts a new one; the prompt carries the whole post. The thread files aren't touched. The message holds the passage in a `<selection>` tag and enough text around it to tell which copy is meant when the words occur twice.

**Reply format.** The reason first, at most 60 words, then one block:

```
It claims more than the post shows.
<replacement>
Most agents leave a workaround behind.
</replacement>
```

Text streams as the reason only; hide the block while it's half-written. The replacement keeps the file's line endings and loses blank lines at its ends. To suggest nothing, the agent repeats the passage and says why.

**Anchor.** `{from, text, before, after}` against post.md's body: the selection without blanks at its ends, its offset, and about 32 characters on each side. `locate(body, anchor)` looks at every occurrence of `text`: one with both neighbors wins, then one with either, the nearest to `from` if several. When the words stood in the body more than once at the time of asking, position decides nothing: the anchor keeps which of the copies sharing a neighbor it was and how many there were, and with another number of them the text counts as changed. An occurrence with neither counts only when it's the only one and the text is long enough (24 characters or more) not to be a coincidence. None: the text changed. The page runs it on the text as typed, so "Text changed" is derived and never stored; undoing the change brings the card back. The server runs it again before Accept, on the edits before the gate and on the body inside the queue.

**Accept.** Check the card on disk plus `files` → gate → one `git.exclusive`: anything still dirty as human, the agent's commit, then Adam's text when it differs. The step is the post's. Afterwards remove the card and run `pushAfter()`. If the agent's commit is made and the second fails, answer with the error and keep the card, whose text is now stale; the page keeps Adam's typed text readable there until he dismisses it. The same goes for a card that turns stale while he's editing it. The editor is read-only while an accept or restore is on its way, so nothing typed can collide with it.

**Cards file.** `.studio/cards/<slug>.json`, read and written one change at a time, because an ask can end while Adam dismisses another card. Only ended asks are stored, with outcome `done`, `stopped` or `error`. A retry replaces its card. A file that doesn't read is an error naming it, as for threads.

**Layout.** Cards are 284px wide, 24px right of the text, level with their passage and pushed down when they'd overlap. In a pane under 1310px the text column moves left (32px margin, `min(68ch, 100% - 348px)`), as in the mockup. Without layout (jsdom), CodeMirror has no coordinates: fall back to stacking, never throw. After Accept or Dismiss the focus goes to the editor.

**Rail in Revise.** Collapsed by default to a 52px strip: an open button and the four agents, each with its setting in a tooltip. Opened, it lies over the pane with the roster and the thread, and says "In Revise, select text to ask an agent" where the composer would be. Other steps don't change.

**History rows.** Author: `Studio-Author: agent` → the agent's name, `human` → "You", none → "Outside studio · <git author>". A commit without a step reads "No step". Pushed means reachable from a ref of origin. "Your edit": `Studio-Author: human` whose next older commit in this post's list is an agent's. The marker comes from the whole list, before any filter.

**Diffs.** Both sides are the folder's three files as those commits have them, under the folder's name at that time (a rename's parent has the old one). `a` and `b` must be in the post's history; the server puts the older first. Prose: pair changed paragraphs and mark words inside them; fold unchanged runs into one line saying how many. Name the file above its part when it isn't only post.md. When only formatting in the front matter changed, say so and point to Markdown.

**Restore.** A version is the post folder in that commit. Restore writes every one of the three files the version has, byte for byte, and leaves a file the version doesn't have as it is; the commit names no agent. The stage comes back with the file, because the ticket asks for `post.md` to equal the version. So when the post is published and the version isn't, say beside the button: "This version isn't published. Restoring it takes the post off the site once the PR merges." With two commits selected, Restore is about the newer one. It's disabled on the newest commit when nothing is unsaved. A post with broken front matter can be restored: that's a way to fix it.

## Verification

**Commands:** (the first three can run together; the build after them, because `check` and `build` both write `.astro/`)
- `npx vitest run plugins/writing-studio` -- expected: all pass, old and new.
- `npx vitest run src scripts` -- expected: all pass.
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: succeeds, `check-no-studio` passes, no path in `dist/` contains `studio`.

**Manual checks:**
- In a throwaway clone under the session's scratch folder, on `blog/<slug>`, with a local bare `origin` and a `gh` stub first on `PATH`, run `npm run dev -- --port <free port>` and use headless Chrome on a made-up post in Revise. Rewrite the intro, select a paragraph, Ask Skeptic (a real Claude turn), save the card with an edit: a human gate commit and two card commits in History, "your edit" on the last. Filter to Agent, shift-click two versions, restore one: `Restore <sha>`. `git log` and `git diff-tree` agree, and nothing was rewritten.
- In that run, look at screenshots at 1440 and 1024px: toolbar, two cards, collapsed and open rail, History with prose and Markdown diffs. Stop the server afterwards.

## Auto Run Result

Status: built

**Summary:** In Revise, selecting text offers Ask Editor, Ask Skeptic and Ask Drafter (toolbar and ⌘K). The reply is a suggestion card beside the passage, which Adam accepts (one agent commit), edits (an agent commit, then his own) or dismisses. The History drawer lists the post's commits, marks "your edit", filters, diffs, compares two versions, and restores one as a new `Restore <sha>` commit.

**Files changed** (under `plugins/writing-studio/src/` unless noted):
- `shared/cards.ts`, `shared/history.ts` -- anchors, stale cards and reply parsing; rows, the "your edit" rule, filters and diffs
- `server/git.ts`, `server/post-files.ts` -- a post's files at a commit, unpushed commits, history and diffs through a folder rename
- `server/saver.ts` -- accept and restore, each in one hold of the git queue
- `server/agents/cards.ts`, `run.ts`, `slots.ts`, `turns.ts`, `roles.ts` -- asking, accepting and dismissing; the last two new modules came out of `turns.ts`; the Revise prompts
- `server/middleware.ts`, `server/integration.mjs` -- the routes; `diff` prebundled
- `app/Revise.tsx`, `useCards.ts`, `History.tsx`, `Diff.tsx` -- toolbar, cards and the drawer
- `app/Workspace.tsx`, `AgentRail.tsx`, `Editor.tsx`, `useEditing.ts`, `api.ts`, `parts.tsx`, `studio.css` -- wiring, the collapsed rail, in-place text updates, styles
- test files beside them; `package.json`, `package-lock.json` (`diff` 9.0.0); `CLAUDE.md`, `.claude/skills/start-writing/SKILL.md`

**Changed in the follow-up review:** `shared/cards.ts` (telling copies of the same words apart), `app/useCards.ts` (leave warning in every step), `app/Revise.tsx` and `app/Editor.tsx` (the toolbar after Accept), with tests in `shared/cards.test.ts` and `app/StudioApp.test.tsx`.

**Review findings, follow-up pass:** 4 from one lens (quick). Patched: 3 (0 high, 2 medium, 1 low). Deferred: none. Rejected: 1.
- Text typed in a card disappears when another tab accepts or dismisses that card — it takes the same card in two tabs and Adam's own click in the other one, and the fix adds more than it's worth.

**Review findings, first pass:** 4 from one lens (quick). Patched: 3 (0 high, 2 medium, 1 low). Rejected: 1.
- "Your edit" counts more than the `trailer-report` row for a renamed post — OKR-3's pass or fail comes out the same, and matching the count needs rename tracking in the report.

**Follow-up review:** false: this pass patched nothing high.

**Verification (on the final code):**
- `npx vitest run src scripts`, in three shards: 963 passed. That filter also matches every plugin test, so it covers `npx vitest run plugins/writing-studio` too.
- The new and changed tests fail on the code from before this pass.
- `npm run check`: 0 errors. `npm run build`: passes, `check-no-studio` clean, no `studio` path in `dist/`.
- The live run in a browser is from before both reviews' patches (see Implementation Notes) and wasn't repeated.

**Residual risks:**
- The selection toolbar's patches from both reviews were tested only automatically, not in a real browser.
- When the same words stand in the post more than once with the same words around them, changing one copy marks the cards on the others "Text changed", until that's undone.
- Text typed inside a card is only in that tab. Leaving asks first, but a crash loses it.
- A failed commit, a disk conflict and Codex's refusal were tested only automatically, not in the browser.
- A restore brings back every post file the version has, `notes.md` and `seed.md` too. Later text stays in History.
