---
title: 'Adam shapes a seed into a ready idea with Clio and the Skeptic'
type: feature
ticket: '3'
created: '2026-12-16'
status: done
baseline_revision: '49dbd156c69d4a72a728ad0bc9771b03c31b846f'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - docs/plans/2026-12-15-writing-studio.md
  - plugins/writing-studio/src/admin/StudioPage.tsx
  - digital-garden/README.md
  - digital-garden/_template.md
warnings: [oversized]
deferred:
  - summary: >-
      CLAUDE.md, the plugin's package.json description and the design doc's status line still describe the Writing Studio as a prototype on synthetic or mock data.
    evidence: |-
      CLAUDE.md line 46 says "Currently a prototype on synthetic data" (open as DW-1 since story 1). plugins/writing-studio/package.json's description starts "PROTOTYPE.", and docs/plans/2026-12-15-writing-studio.md says "clickable prototype with mock data ... Ready for story 1". Story 3 deleted mock.ts and synthetic.ts and made shaping real, so nothing synthetic is left. The fix edits an agent-context file, so the review deferred it.
    location: >-
      CLAUDE.md:46; plugins/writing-studio/package.json:5; docs/plans/2026-12-15-writing-studio.md:7
    severity: low
---

<intent-contract>

## Intent

**Traces:** REQ-12, REQ-13, REQ-14, REQ-15, REQ-16, REQ-17, REQ-18, REQ-19; INV-6, INV-7, INV-8

**Problem:** Shaping is synthetic: `synthetic.ts` fakes Clio and the Skeptic, the card's "write" only changes page state, and the page offers Start drafting on ideas with no title, point or audience.

**Approach:** Give a session a shaping phase. Clio and the Skeptic run through the existing `/__studio` turn route with shaping roles and end each reply with a JSON `<proposal>` block the middleware parses. A new `/shape` route writes the card's values to the garden file through one pure function the page also uses for its preview. A switch route moves the same session on to drafting. `synthetic.ts` and `mock.ts` are deleted.

## Boundaries & Constraints

**Always:**
- INV-6: Clio and the Skeptic run only on Start shaping or Send. Opening the Shape step, typing in the card, previewing and writing send nothing to Anthropic.
- INV-7: shapers get the panel's lockdown (`agentOptions`: Read, Glob, Skill, `readGate`, no MCP, no connectors, no hooks). Only the middleware writes the garden file.
- INV-8: shapers run with `cwd` at the repo root, `settingSources: ['project']`, `skills: ['writing-style']` and a role prompt that loads it.
- A garden write changes only the `title`, `point`, `audience`, `stage` and `tended` lines (each rewritten only when its value changes; `tended` always becomes today) plus optional appended shaping notes. Every other byte stays. It never sets `post`, and it never moves `stage` to or from `published`.
- Story 1 and 2 sessions (no `phase`) stay drafting sessions and load as before. Drafting ignores shaping lines.
- Complete ideas with no session still open on Start drafting. An idea with a drafting session reopens it (REQ-06), even if a field is missing.

**Never:**
- No shaping from a drafting or handed-off session. No change to the hand-off's garden write (story 2 sets only `post`), the drafting prompts or the panel.
- Don't edit `digital-garden/README.md` or `_template.md`. Don't touch `.studio/sessions/two-way-doors-in-practice/` or `.studio/sessions/studio-smoke-test/`.
- No API key; no Agent SDK `outputFormat` (the proposal is parsed from the text, as the Drafter's change note is).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-12 | Start shaping | `POST /sessions {slug, phase:"shaping"}` | 201; `session.json` `phase: "shaping"`; `/garden` keeps the file's stage as status and sets `shaping: true` | 409 if a session exists |
| REQ-12 | Shapers only | Shaping turn, `target: "all"` | Only Clio and the Skeptic queries run, with shaping roles | `target` `drafter` or `editor` → 400 |
| REQ-13 | Reply to one | `target: "skeptic"` | Only the Skeptic runs; user line `{target:"skeptic", shaping:true}` | — |
| REQ-14 | Proposal | Skeptic reply ends `<proposal>{"point":"P","audience":"A","title":"T"}</proposal>` | Line `proposal {point, audience}` (no title: not its field); `text` without the block; SSE `reply` carries `proposal` | — |
| REQ-14 | Bad structure | Reply with no block, broken JSON, or no own fields | Line has `text` (whole, if the JSON didn't parse) and no `proposal` | — |
| REQ-15 | Card wins | Write `{title:"Mine", …}` after Clio proposed "Hers" | File `title: Mine` | — |
| REQ-16 | Preview | Write with `preview` ≠ the text the middleware computes now | 409; file unchanged | Page reloads the file and session |
| REQ-17 | Write ready | Seed, all three filled, notes off | `stage: ready`, three fields set, `tended` today; body byte-identical | — |
| REQ-17 | Untouched | Fixture with `planted`, `post:` empty, extra keys, `## Notes` | Only the five lines (and notes) differ | — |
| REQ-18 | Save progress | Point empty | Title and audience saved, `point:` unchanged, `stage` unchanged | — |
| REQ-19 | Notes | Notes ticked, two rounds since the last write | Appended `## Shaping notes (YYYY-MM-DD)` list; a second write appends only newer lines | Nothing to note → nothing appended |
| REQ-17 | Ready moves on | `POST /sessions/:slug/draft` on a shaping session | `phase: "drafting"`, `agents: {}`; next turn runs the panel; status `drafting` | 409 drafting already or turn running; 404 none |
| REQ-17 | No leak | Drafting turn after shaping | Drafter's `<panel-comments>` hold no shaping replies; versions number from v1 | — |

</intent-contract>

## Code Map

- `plugins/writing-studio/src/server/types.ts` -- wire types. `SessionFile` (`agents`, `pinned`, `handoff`), `UserTurn`, `AgentTurn`, `ReplyEvent`, `GardenItem.notes` (synthetic only; drop it).
- `plugins/writing-studio/src/server/files.ts` -- `parseFrontMatter`, private `field`, `yamlScalar`, `setFrontMatterField` (story 2; byte-preserving, tested in `files.test.ts:399-442`), `localDate`, `deriveStatus`, `sessionFiles` → `readGardenEntry` → `listGarden`, `createSession`, `updateSession` (serialized per session), `writeAtomic`, `gardenFile`, `linkGardenPost`.
- `plugins/writing-studio/src/server/agent.ts` -- `AGENTS` roles, `VOICE`, `agentOptions` (lockdown; reuse it for shapers), `agentPrompt`, `runTurn`.
- `plugins/writing-studio/src/server/middleware.ts` -- `turn()` (one streaming/abort/save loop for the panel), `unseenComments`, `targetFrom`, `running` slots, route table, `pin`, `handOff`.
- `plugins/writing-studio/src/shared/draft.ts` -- pure, shared by server and page; the pattern for the new shared module (`splitChangeNote` hides an unclosed tail while streaming).
- `plugins/writing-studio/src/admin/session.ts` -- `Session` (already has `proposal`, `changed`, `edited`), `emptySession`, `draftingSession`; imports from `./mock` and `./synthetic`.
- `plugins/writing-studio/src/admin/StudioPage.tsx` -- `startShaping` and the shaping branch of `send` (~420-476), `editField`, `shapingNotes`, `writeToGarden`, `TODAY`, the "Shaping is synthetic" badge, the idle view (~825-874: synthetic Shape row plus Start drafting), the open-session effect (~235-246), `loadSession`, `ProposalCard` (~1630), `IdeaCard` notes block, `Steps`. `ThreadPane` already handles shaping labels, targets and `allLabel`.
- `plugins/writing-studio/src/admin/api.ts` -- `startSession`, `sendTurn(slug, text, target, handlers)`.
- `plugins/writing-studio/src/admin/mock.ts`, `synthetic.ts` -- to delete; the `agents` roster, `Agent` and `AgentReply` move out of `mock.ts`.
- Tests: `server/{files,agent,middleware}.test.ts`, `server/test-fixtures.ts` (`GARDEN`: `two-way-doors-in-practice` and `static-today-editable-tomorrow` are seeds with no fields; `good-architects` is ready), `admin/{api,session,StudioPage}.test.ts(x)`, `shared/draft.test.ts`.
- `yaml` 2.x: `stringify(v, { lineWidth: 0 })` gives a correct one-line scalar (plain `Good architects, not good architecture`; quoted `"a: b"`, `"007"`), matching story 2's tests.

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/src/server/types.ts` -- `Field`, `ShapingFields`, `Proposal = Partial<ShapingFields>`, `SHAPER_IDS` (`clio`, `skeptic`), `SHAPER_FIELDS` (`clio: [title]`, `skeptic: [point, audience]`); `UserTurn.shaping?`, `AgentTurn.shaping?` and `proposal?`; `SessionFile.phase?: "shaping" | "drafting"` and `shaped?: { through: number; at: string }`; `ReplyEvent.proposal?`; `GardenItem.shaping?: true`; remove `GardenItem.notes`; add `ShapeResult { view: SessionView; item: GardenEntry; text: string }` -- REQ-12 to REQ-19.
- [x] `plugins/writing-studio/src/shared/garden.ts` (new, pure; the page imports it) -- move `parseFrontMatter`, `field`, `yamlScalar` (now `yaml` stringify, single line) and `setFrontMatterField` here (empty value writes a bare `key:`), plus `localDate`; add `cleanField`, `splitProposal`, `shapingNotes`, `shapeGardenFile` per Design Notes. `files.ts` imports and re-exports what its callers and tests use -- REQ-14, REQ-16 to REQ-19.
- [x] `plugins/writing-studio/src/server/files.ts` -- `deriveStatus`: a shaping session gives the stage; `listGarden` sets `shaping: true`; `createSession(root, slug, phase?)`; `readGardenFile(root, slug)` (text; 404 unknown); `readGardenItem(root, slug)` (the entry `/garden` would list); `writeGardenFile(root, slug, text)` (atomic) -- REQ-12, REQ-17.
- [x] `plugins/writing-studio/src/server/agent.ts` -- `SHAPING_ROLES` for Clio and the Skeptic; `agentOptions({ …, shaping? })` swaps in the shaping role and keeps everything else; `shapingPrompt({ agentId, gardenText, message, resuming, target, card })` -- REQ-12, REQ-13, INV-7, INV-8.
- [x] `plugins/writing-studio/src/server/middleware.ts` -- `POST /sessions` takes `phase`; `turn()` branches on the session's phase (shapers, `card` in the body, `splitProposal`, `shaping: true` lines, `proposal` on the line and the `reply` event) and drafting filters out shaping lines; `GET /garden/:slug` → `{ slug, text }`; `POST /sessions/:slug/shape`; `POST /sessions/:slug/draft` -- REQ-12 to REQ-19.
- [x] `plugins/writing-studio/src/admin/api.ts` -- `startSession(slug, phase?)`, `sendTurn(…, handlers, extra?: { card })`, `getGardenFile(slug)`, `writeShape(slug, body)` → `ShapeResult`, `beginDrafting(slug)` → `SessionView`.
- [x] `plugins/writing-studio/src/admin/agents.ts` (new) -- the roster, `Agent` and `AgentReply` (gains `proposal?`) from `mock.ts`; delete `mock.ts` and `synthetic.ts`; repoint imports (`session.ts`, `StudioPage.tsx`, tests).
- [x] `plugins/writing-studio/src/admin/session.ts` -- `shapingSession(item, view, fileText)` per Design Notes "Card"; `draftingSession` skips shaping lines -- REQ-14, REQ-15.
- [x] `plugins/writing-studio/src/admin/StudioPage.tsx` -- wire per Design Notes "UI" -- REQ-12, REQ-15 to REQ-19.
- [x] Tests -- new `shared/garden.test.ts`; extend `server/{files,agent,middleware}.test.ts`, `admin/{api,session,StudioPage}.test.ts(x)`; update tests that import `mock`, `synthetic` or `parseFrontMatter`/`setFrontMatterField` from `files.ts`. Cover every I/O row, `splitProposal`, `shapeGardenFile` (stage rules, bare empty fields, quoting, untouched bytes, CRLF, a file without a trailing newline) and `shapingNotes`.

**Acceptance Criteria:**
- REQ-12: WHEN Adam opens an idea with no session that is missing a title, point or audience, the studio shall show the Shape step as current, with Clio and the Skeptic and a Start shaping action beside its Anthropic notice.
- REQ-12: WHILE an idea with no session is missing a title, point or audience, the studio shall not show Start drafting.
- REQ-12: WHEN Adam opens a complete idea with no session, the studio shall offer Start drafting as before.
- REQ-13: WHEN Adam presses Start shaping, the studio shall show a streamed reply from Clio and one from the Skeptic.
- REQ-14: WHEN a shaping round ends, the card shall show the fields Clio and the Skeptic proposed.
- REQ-14: IF a shaping reply has no proposal, THEN the studio shall show the reply's text and leave the card unchanged.
- REQ-15: WHEN a round changes a field, the card shall mark that field "updated".
- REQ-15: WHEN Adam types in a field, the card shall mark that field "edited by you" and keep his text until an agent changes that field.
- REQ-16: WHILE the card is open, the studio shall show the new front matter and any appended notes exactly as the write produces them.
- REQ-18: WHILE any card field is empty, the write button shall read "Save progress".
- REQ-17: WHILE all three card fields are filled, the write button shall read "Write to garden file".
- REQ-17: WHEN the written idea is ready, the studio shall show status "ready" and offer Start drafting in the shaping view.
- REQ-17: WHEN Adam presses that Start drafting, the studio shall run the panel on the same session.
- REQ-12, REQ-06: WHEN Adam reloads during shaping, the studio shall reopen the shaping session with its rounds, and the card rebuilt from the file and the proposals since the last write.

## Implementation Notes

- `shared/garden.ts` holds the front matter helpers; `files.ts` imports them, and the tests import `parseFrontMatter`/`setFrontMatterField` from `shared/garden.ts` directly (their tests moved to `shared/garden.test.ts`), so `files.ts` re-exports nothing.
- `FIELDS` joined `SHAPER_IDS`/`SHAPER_FIELDS` in `types.ts`, so the server, `shared/garden.ts` and the page share one field order.
- `splitProposal` hides an unclosed trailing `<proposal` itself (like `splitChangeNote`), so a stopped shaping reply is saved without its half block.
- `shapeGardenFile` appends the notes with the file's own line ending (CRLF files stay CRLF), and throws for a stage that isn't one; the `/shape` route answers that (or unreadable front matter) with 409.
- `/shape` holds the session's `running` slot (kind `shape`) while it writes, so no turn or switch starts mid-write. A turn's closing `agents` update is skipped when the phase changed under it, so shaping SDK ids can't land on a session already switched to drafting.
- `Steps` marks the current step with `aria-current="step"`; the page tests use it.
- Manual check: run on 2026-12-16 against a standalone Node server built exactly like `integration.mjs` (`createStudioMiddleware({ root, query })` with the real SDK) on port 4399, because a dev server for this worktree already held 4321 and Astro's lock. Two Sonnet rounds (all, then Skeptic); write and `/draft` behaved as specified; the temporary file and session were deleted.
- Parent verification (2026-12-16): the first `npm run test:run` failed once in 316 (the REQ-19 notes test). In a parallel round Clio and the Skeptic append their lines in whichever order they finish, so `shapingNotes` listed the round's proposals in finish order. Fixed in `shared/garden.ts`: within a round the proposals follow `SHAPER_IDS` (Clio, then the Skeptic), as the thread shows them. Added a `garden.test.ts` case with the Skeptic saved first. After the fix: 12 consecutive full runs, each 317 passed. `npx vitest run plugins/writing-studio scripts` 231 passed; `npm run check` 0 errors, 0 warnings; `npm run build` passes the no-studio check; `mock.ts` and `synthetic.ts` are gone. Matrix audit: every I/O row has a test that ran and passed (middleware rows in the "shaping sessions", "shaping writes" and "moving on to drafting" groups; the untouched-fields row also in `garden.test.ts`). No temporary garden file or session is left from the live check.

## Plan Change Log

## Review Triage Log

### 2026-12-16 — Review pass
- verdicts: 5 findings — high 0, medium 0, low 5, false 0, maybe-false 0
- findings:
  - `[low]` `[reject]` quick: `beginDrafting` checks `running` but doesn't hold the slot across its `updateSession`, so a `/shape` or a shaping turn can start in that gap (`middleware.ts`, `beginDrafting`) — Real: the switch awaits one serialized `session.json` update without taking the slot. Reaching it needs a second request within those milliseconds. On the page, Start drafting is disabled while a write or turn runs, and a human can't click Write or Send inside the switch's round trip. Even then, the write lands legitimately and a racing shaping turn only makes the first drafting turn answer 409, which the page reports. The fix adds a guard (take and release the slot), more than a direct correction.
  - `[low]` `[patch]` quick: `setFrontMatterField` ends the replaced block at a blank line, so a block scalar with a blank line inside (`point: |`, `  First.`, blank, `  Second.`) leaves `  Second.` behind and the field reads back wrong (`shared/garden.ts`) — Reproduced: `point` read back as `"New point\nSecond."`. Fixed: the block now ends after the field's last indented line, and blank lines count as part of it only when another indented line follows them. Blank lines before the next key or the closing `---` stay. New `garden.test.ts` case checks the exact output and that `point` reads back as "New point".
  - `[low]` `[reject]` quick: `splitProposal` also hides an unclosed trailing `<proposal` on a finished reply, so a reply whose model forgot `</proposal>` is saved without the half block, and its proposal shows neither on the card nor in the thread (`shared/garden.ts`, applied in `middleware.ts`) — Real, and it departs from the Design Notes' "whole text when the JSON doesn't parse". REQ-14's observable outcome holds: the reply's prose shows and the card is unchanged. Replies are capped at 150 words and told to end with the closed block, so a missing `</proposal>` is rare, and Adam can ask again. The fix adds a parameter or branch to tell finished replies from streaming and stopped ones.
  - `[low]` `[reject]` quick: the card's Start drafting shows whenever the garden file is complete, so after a ready write, unsaved typing or newer proposals are dropped when Adam starts drafting, and the Drafter uses the file's values (`StudioPage.tsx`, `draftShaped` and `ProposalCard`) — Real, but off the usual path (write, then Start drafting at once, where the card equals the file). The file holds what Adam last wrote and turns.jsonl keeps every proposal, so only unsaved typing is lost. The fix adds a dirty check, a disabled state and a message. Recorded as a residual risk.
  - `[low]` `[defer]` quick: `CLAUDE.md:46` still calls the Writing Studio "a prototype on synthetic data"; the plugin's `package.json` description ("PROTOTYPE.") and the design doc's status line are stale too — Real: this change deletes the last synthetic code. The fix edits an agent-context file (`CLAUDE.md`, already open as DW-1), so the entry is deferred with the other two stale descriptions, which share its root cause.

## Design Notes

**Session phase.** One session per idea, as before. `POST /sessions {slug, phase: "shaping"}` writes `phase: "shaping"`. A missing `phase` means drafting. Every turns.jsonl line written while shaping carries `shaping: true`. `deriveStatus`: published stays published; a shaping session gives the file's stage; otherwise story 2's rule. `POST /sessions/:slug/draft` sets `phase: "drafting"` and `agents: {}`, so the drafting Clio and Skeptic start fresh SDK sessions with their panel roles and the garden file (now shaped). Drafting `turn()` filters shaping lines out before `versionsOf` and `unseenComments`. Keep one `turn()`: the phase picks the addressed agents, the prompt and options builders, and the line post-processing. Don't copy the streaming, abort and save loop.

**Shaping turn.** Body `{ text, target?, card? }`. `target` must be `all`, `clio` or `skeptic`; `all` addresses both shapers. `card` holds the three card strings, defaulting to the file's values, so agents see Adam's edits. `shapingPrompt`: a first turn (not resuming) carries `<garden-idea>`; every turn carries the card as `<card>` lines (`title: …`, `(empty)` when blank), then "Adam's message to you and the Skeptic:" (or "…to you and Clio:") or "Adam's message to you:". Role prompts: each loads `writing-style` (the shared `VOICE` text), says that before anything is drafted Clio and the Skeptic shape an idea from `digital-garden/` (see its README), and gives the agent its fields: Clio the working title, the Skeptic the point (the main claim, in one sentence) and the audience (who it's for, in a phrase). Each asks at most three one-line questions, proposes, and stays within 150 words. Each ends every reply with exactly one block, with nothing after it, re-proposing an unchanged value:
```
<proposal>{"point": "…", "audience": "…"}</proposal>
```
Only `done` replies carry a `proposal`.

**splitProposal(agentId, text)** → `{ reply, proposal? }`. Take the last `<proposal>…</proposal>` at the end of the text (trailing whitespace allowed; strip a ```` ```json ```` fence inside). If it parses to a JSON object, drop the block from `reply` and keep the agent's own `SHAPER_FIELDS` whose values are strings that are non-empty after `cleanField`. If no own field survives, there's no `proposal`. If the JSON doesn't parse, `reply` is the whole text. While streaming, the page hides an unclosed trailing `<proposal`.

**cleanField.** Trim and collapse whitespace runs (newlines included) to one space. Card values, proposals and the write all go through it.

**shapeGardenFile(text, card, { notes, today })** → `{ text, front, appended, stage, complete }`. `complete` means all three cleaned values are non-empty. For each field whose cleaned value differs from the file's current value (`field`), `setFrontMatterField` writes it (empty → `point:`). Stage: complete and `seed`/`growing` → `ready`; anything else unchanged. `tended` → today. With notes, append `\n## Shaping notes (<today>)\n\n- …\n` after making sure the text ends with a newline. `front` is the new `---` block; `appended` is the added text, or "".

**shapingNotes(turns, through)**, for shaping lines at index ≥ `through`: a user line → `You: <cleaned text, cut to 160 characters with …>`; a finished agent line with a proposal → `Clio proposed the title "T".` / `The Skeptic proposed the point "P" and the audience "A".` (only the fields it gave). Other lines are skipped.

**Write route.** `POST /sessions/:slug/shape {title, point, audience, notes, preview}`. 404 no session; 409 when not shaping, when a turn runs, or when `preview` differs from `shapeGardenFile(current file, card, { notes: notes ? shapingNotes(turns, shaped?.through ?? 0) : [], today: localDate() }).text` ("digital-garden/<slug>.md changed since the preview. Check it again."). 400 for a missing `preview` or non-string fields. Then `writeGardenFile`, `updateSession` → `shaped: { through: turns.length, at }`, and answer `ShapeResult`. Shaping only writes. The `tended` rule is the shaping write's (REQ-17's group); the hand-off's `post` write stays as story 2 left it.

**Card** (`session.ts`). `shapingSession(item, view, fileText)`: rounds from shaping lines, like `draftingSession` (kind `shaping`; each reply's `summary` comes from its proposal: "proposed the title", "proposed the point and audience", or "no proposal"). The derived card starts from `fileText`'s front matter fields and applies each finished proposal at index ≥ `shaped.through`, in order. `changed` lists the fields the last such round changed (compared with the value before that round). `edited` is `[]`. The page keeps Adam's typing as an overlay per idea (`edits: Partial<ShapingFields>`). Shown value = edit ?? derived. `edited` = the overlay's keys. "updated" shows only on fields not edited. After a round, drop the overlay keys that round changed. After a write, clear the overlay.

**UI.** The open-session effect also opens an idea with `shaping: true`. `loadSession` reads the session and, for a shaping session, `getGardenFile` too (page state `files[slug]`), then builds `shapingSession`. In the idle view, an idea missing a field gets: "This idea is missing a <fields>. Shape it with Clio and the Skeptic before drafting.", a shaper roster (Clio · Sonnet · title; Skeptic · Sonnet · point and audience), and Start shaping with the default notice. There is no PanelRoster and no Start drafting. Start shaping → `startSession(slug, "shaping")` (a 409 loads the existing session) → `sendTurn` with `FIRST_SHAPING_MESSAGE = "Help me shape this idea."`, target `all` and the card. The live round streams like a panel turn: `Live` targets the shapers, and thread text goes through `splitProposal(...).reply`. Send in shaping posts the card. Its notice reads "Sends your message, the idea and the card to Anthropic." `ProposalCard`'s preview is `shapeGardenFile(files[slug], shownCard, { notes: withNotes ? shapingNotes(view turns, through) : [], today })`. It shows `front`, then "The rest of the file stays as it is.", then `appended` if any. The checkbox label counts the notes. Write is disabled while a turn streams or before the file loads. A failed write shows `role="alert"` by the button and reloads the file and session. Once `!needsShaping(selected)`, the card footer shows that the idea is ready and offers Start drafting (default notice) → `beginDrafting` → `draftingSession` → `draftTurn(FIRST_MESSAGE, "all")` → reload the garden. Keep the shaping view's composer usable. Remove the "Shaping is synthetic" badge, `TODAY`, `fromSlug`'s synthetic use and IdeaCard's notes block. `Steps` gets `shaping={needsShaping(selected) || phase === "shaping"}`. The list's "· shaping…" reads `g.shaping`.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio scripts` -- expected: all pass.
- `npm run test:run` -- expected: all pass (baseline: 247 tests in 20 files).
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: succeeds; "check-no-studio: no Writing Studio code in dist/".
- `test ! -e plugins/writing-studio/src/admin/mock.ts && test ! -e plugins/writing-studio/src/admin/synthetic.ts` -- expected: exit 0.

**Manual checks (dev server on a spare port; spend at most two shaping rounds, all on Sonnet):**
- Copy `digital-garden/what-makes-good-architecture.md` to a temporary `digital-garden/studio-shape-test.md`. `/__studio/garden` lists it as seed. Start a shaping session; round 1 to all gives two `reply` events with proposals (Clio a title, the Skeptic a point and audience); round 2 to the Skeptic alone gives one. Write with notes and an edited title through `/shape`, using a `preview` built with `shapeGardenFile`. `git diff --no-index` against the copy shows only the five lines plus the notes, and the new file equals `preview`, with `stage: ready`. `/draft` switches the phase. Delete the temporary file and its session folder.

## Auto Run Result

- Status: built
- Summary: Shaping is real. An idea missing a title, point or audience opens on the Shape step with Clio and the Skeptic and a Start shaping action, and no Start drafting.
  - **Shaping session:** Start shaping creates the idea's session in a shaping phase (`session.json` `phase: "shaping"`). Its status stays the garden file's stage, not "drafting".
  - **Agents:** Clio (title) and the Skeptic (point and audience) run on Sonnet through the existing turn route, with the panel's read-only lockdown and the `writing-style` voice. Each gets the garden idea and the card as it stands, including Adam's edits. Each ends its reply with a JSON `<proposal>` block. The middleware keeps only that agent's own fields and saves them on the turn line and in the `reply` event. A reply with no readable fields keeps its text and changes nothing.
  - **Card:** it starts from the garden file and applies each proposal since the last write. It marks the fields the last round changed "updated" and the fields Adam typed "edited by you"; his typing wins until an agent changes that field.
  - **Write:** the card is written through one pure function, `shapeGardenFile`, which the page also uses for its preview. The middleware refuses a write whose preview no longer matches (409), so the diff always equals the preview. Only the title, point, audience, stage (seed or growing → ready when all three are filled) and `tended` (today) lines change, plus an optional dated `## Shaping notes` list. "Save progress" keeps the stage.
  - **Drafting:** once the idea is ready, Start drafting moves the same session on to drafting with fresh panel sessions. Drafting ignores the shaping lines.
  - `mock.ts` and `synthetic.ts` are deleted.
- Files changed:
  - `plugins/writing-studio/src/shared/garden.ts` (new) -- front matter helpers moved from `files.ts`, plus `cleanField`, `splitProposal`, `shapingNotes` and `shapeGardenFile`, shared by the middleware and the page
  - `plugins/writing-studio/src/server/types.ts` -- shaper ids and fields, the card and proposal types, the session `phase` and `shaped`, `shaping` and `proposal` on turn lines, `ShapeResult`; `GardenItem.notes` removed, `shaping` added
  - `plugins/writing-studio/src/server/files.ts` -- a shaping session keeps the stage as status; `createSession` takes a phase; `readGardenFile`, `readGardenItem`, `writeGardenFile`
  - `plugins/writing-studio/src/server/agent.ts` -- `SHAPING_ROLES`, `agentOptions({ shaping })`, `shapingPrompt`
  - `plugins/writing-studio/src/server/middleware.ts` -- shaping turns, `GET /garden/:slug`, `POST /sessions/:slug/shape`, `POST /sessions/:slug/draft`; drafting filters out shaping lines
  - `plugins/writing-studio/src/admin/api.ts` -- `startSession(slug, phase)`, `sendTurn(…, { card })`, `getGardenFile`, `writeShape`, `beginDrafting`
  - `plugins/writing-studio/src/admin/agents.ts` (new) -- the agent roster and reply type from `mock.ts`
  - `plugins/writing-studio/src/admin/session.ts` -- `shapingSession`; `draftingSession` skips shaping lines
  - `plugins/writing-studio/src/admin/StudioPage.tsx` -- the Shape step, live shaping rounds, the card with marks and Adam's typing, the exact preview, Save progress and Write to garden file, Start drafting once ready; the synthetic badge and notes block removed
  - `plugins/writing-studio/src/admin/mock.ts`, `synthetic.ts` -- deleted
  - Tests: `src/shared/garden.test.ts` (new); `src/server/{files,agent,middleware}.test.ts` and `src/admin/{api,session,StudioPage}.test.ts(x)` extended
- Review findings: 5 from 1 lens (quick). Verdicts: high 0, medium 0, low 5, false 0, maybe-false 0.
  - Patched, 1 (low): `setFrontMatterField` cut a block scalar short at a blank line inside it, so a multi-paragraph field read back wrong. The block now runs to the field's last indented line. Test added.
  - Deferred, 1 (low): CLAUDE.md, the plugin's `package.json` description and the design doc's status line still call the studio a prototype (agent-context file; see `deferred` and DW-1).
  - Rejected, 3 (low), each with its reason in the Review Triage Log:
    - `/draft` doesn't hold the busy slot during its update. It needs a second request within milliseconds.
    - A finished reply that never closes its `<proposal>` block is saved without the half block. This is rare, and REQ-14's outcome holds.
    - Start drafting after a ready write drops unsaved card typing. This is off the usual path, and the file and turns keep everything written.
- Follow-up review recommended: false. This first pass patched one low entry and no high or medium (patched: 0 high, 0 medium, 1 low).
- Verification:
  - `npx vitest run plugins/writing-studio scripts`: 232 tests in 11 files pass.
  - `npm run test:run`: 318 tests in 21 files pass, five runs in a row (baseline 247 in 20).
  - A flaky notes-order test was found and fixed before review (Implementation Notes). After that fix, 12 more consecutive full runs passed.
  - `npm run check`: 0 errors, 0 warnings.
  - `npm run build`: succeeds; "check-no-studio: no Writing Studio code in dist/".
  - `mock.ts` and `synthetic.ts` are gone.
  - Matrix audit: every I/O row has a test that ran and passed.
  - Live check with real Sonnet agents (Implementation Notes): it used the integration's handler on port 4399, because a dev server already held 4321.
    - Round 1 to both shapers gave a title from Clio and a point and audience from the Skeptic. Round 2 to the Skeptic alone gave one reply.
    - A write with notes and an edited title matched the preview byte for byte. Only the five lines plus the notes changed, with `stage: ready`.
    - `/draft` switched the phase.
    - The temporary garden file and session were removed.
- Residual risks:
  - The page was exercised in jsdom (`StudioPage.test.tsx`) and through the live middleware, not clicked through in a real browser.
  - The dev server already running on port 4321 for this worktree may still hold the old studio routes in memory. Restart it before using the Shape step.
  - The three rejected low findings stand: the `/draft` slot gap, an unclosed `<proposal>` on a finished reply, and unsaved card typing lost on Start drafting after a ready write.
  - `two-way-doors-in-practice` has a story 1 drafting session and no title. It reopens that session (REQ-06), not the Shape step, so it can't be shaped or handed off until that session folder is removed or the file gets its fields by hand.
  - The `tended` rule applies to the shaping write only; the hand-off's `post` write is unchanged from story 2.
