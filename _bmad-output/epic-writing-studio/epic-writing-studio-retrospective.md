---
epic: epic-writing-studio
date: 2026-12-17
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Writing Studio

## Epic summary

Epic: [Adam drafts blog posts with an agent panel in the dev-only Writing Studio](epic-writing-studio.md). Criteria are declared: the epic file has Requirements (REQ-01 to REQ-32), Invariants (INV-1 to INV-9) and `Done when`. No OKRs, by decision.

Focus the user asked for (2026-12-17): story 2's hand-off, the boundaries between the three stories (shared `StudioPage.tsx`, drifting patterns), and a live run of the studio from start to finish.

| Ref | Story | status / state | Risk | Review | Plan range |
| --- | --- | --- | --- | --- | --- |
| 1 | [Adam drafts a garden idea with the Drafter, streamed and saved](tickets/story-adam-drafts-a-garden-idea-with-the-drafter-streamed-and-save.md) | done / done | high | thorough, plus a follow-up pass | `8d7d03a..02e5093` (commits `97d7f81`, `02e5093`) |
| 2 | [Adam drafts with the full panel and hands the pinned draft to EmDash](tickets/story-adam-drafts-with-the-full-panel-and-hands-the-pinned-draft-t.md) | done / done | high | thorough, one pass (follow-up recommended, not run) | `02e5093..49dbd15` (commits `c3b4453`, `e5ee551`, `49dbd15`) |
| 3 | [Adam shapes a seed into a ready idea with Clio and the Skeptic](tickets/story-adam-shapes-a-seed-into-a-ready-idea-with-clio-and-the-skept.md) | done / done | medium | quick, one lens | `49dbd15..HEAD` (commit `0d16389`; end inferred, HEAD is the last epic commit) |

- No tickets are unfinished (`pending_tickets` is empty) and none is still at `built`.
- Ranges: each plan's `baseline_revision` is on `HEAD`'s history. Ordered oldest first, each range runs to the next baseline. Story 1's baseline moved from `e37ff15` to `8d7d03a` before coding, because `8d7d03a` only installs bmad-loop (plan, Implementation Notes).
- Trace (`tickets.py trace`): all 32 REQs covered, no dangling covers or invariants, no covers drift, no OKRs declared. Every plan links. One gap: ticket 1's `context` names `mock.ts` and `synthetic.ts`, which story 3 deleted (`missing_context`); this is expected, not a defect.

### Evidence inventory

| Evidence | Status |
| --- | --- |
| Epic file, 3 story files, 3 plans | Read in full |
| Diff and commits per range | `git_evidence.py` per range; 0 merges |
| `deferred-work.md` (DW-1 to DW-3, all open) | Read |
| `.memlog.md` | Read |
| Companions `StudioPage.tsx`, `styles.ts` | Read for the sections findings cite |
| Source doc `docs/plans/2026-12-15-writing-studio.md` | Opened only where a finding cites it |
| Run folders (`<type>-*/`) | None exist |
| Previous retrospective | None: this is the only epic in the tree |
| Session logs | Not available to this run. Process lessons rely on the plans' triage logs and notes, not on transcripts |
| Operator record for story 2 | `.bmad-loop/operator/2.json` and the plan's Operator Confirmation |

## Findings

Sources: a diff review of `8d7d03a..HEAD` (adversarial, edge-case and verification-gap lenses, run in one sub-agent session rather than one reviewer per lens: a narrowed scope), aggregate views derived by a second sub-agent, and the live run below. I re-checked every finding routed to an action against the code. Two sub-agent claims did not hold and are dropped: "no test checks the Drafter runs on Opus" (`agent.test.ts:65`, `middleware.test.ts:377` do) and "no test checks the first-draft file is kept" (`middleware.test.ts:813` does).

Paths are under `plugins/writing-studio/src/` unless given in full.

### Diff review: story 2's hand-off

Story 2's plan set `followup_review_recommended: true` because "no lens has read the patched hand-off". No follow-up ran. The findings below sit in that patched code.

| # | Sev | Finding | Source | Disposition |
| --- | --- | --- | --- | --- |
| R1 | medium | A disconnect while the hand-off runs can orphan the EmDash post for good. The route aborts the agent on `close` (the review fix). `runHandOff` counts a post only once the `content_create` tool result arrives. If EmDash created the post but the result has not arrived, the route answers 502 and records nothing. Every retry sends the same slug and gets `SLUG_CONFLICT`. The doc comment says a stop can't undo a created post, which holds only after the result. | `server/middleware.ts:407-409`, `server/handoff.ts:146-150`, `:177-199` | Fix now |
| R2 | low | A failing `writeFirstDraft` (disk error, or a directory at that path) after the post exists leaves the same stuck state: 500, no lock, retries hit `SLUG_CONFLICT`. Story 2 rejected this as "needs a disk failure". Its own review fix put a second failing step between create and lock. | `server/middleware.ts:425` vs `:428-437` | Fix now, with R1 |
| R3 | medium | No test covers a hand-off that fails between create and lock. The abort test aborts before the agent emits anything. | `server/middleware.test.ts:910-927` | Fix now, with R1 |
| R4 | low | An unrelated `blog-drafts/<slug>.md` that already exists (from `blog-router`, or another idea whose title slugifies the same) is recorded as this post's first draft (`firstDraft: "kept"`). INV-2 holds to the letter, but the learning loop compares the post with the wrong draft. The page does say "already existed and was kept". | `server/files.ts:393-396`, `admin/StudioPage.tsx:1428` | Defer |
| R5 | low | A turn can start on a session a hand-off has just locked. `turn()` checks `handoff` on a session read before the lock. Unlike `pinVersion`, it does not re-check inside the update chain. Story 2 argued this window for pin only. | `server/middleware.ts:215-224`, `server/files.ts:353` | Defer, into A3 |

Checked and clean: hand-off checks (404/409/412) come before the agent and slot, and the slot is re-checked after the awaits. INV-3 holds: `emdashGate` and `handoffGate` deny publish, delete, `content_update` and anything but the expected draft create. INV-4 and INV-7 hold for the panel, the shapers and the hand-off agent. INV-1 holds: the integration is gated on `command === "dev"` and `apply: "serve"`, with lazy imports and the build check. The story 2→3 boundary holds: `linkGardenPost` still preserves bytes through `shared/garden.ts`, and drafting filters shaping lines for versions and comments on both server and page. Sessions written by stories 1 and 2 still load, and `deriveStatus` composes consistently.

### Aggregate views

| # | Sev | Finding | Source | Disposition |
| --- | --- | --- | --- | --- |
| A1 | medium | `StudioPage.tsx` became a god component. It is 2,065 lines; by blame, 893 from the prototype and 396, 351 and 424 from stories 1, 2 and 3. The `StudioPage` function alone is 821 lines with 21 `useState` hooks, 14 handlers and seven parallel per-slug `Record` maps. It holds list loading, restore, streaming, drafting, shaping, pin, hand-off and preview. No session saw the whole: each story added a feature to the same function. | `admin/StudioPage.tsx:156-976` | Defer: propose a refactor story |
| A2 | low | The same problem is solved twice across stories, so the copies can diverge. Trailing-tag parsers: `splitChangeNote` (regex) vs `splitProposal` (`lastIndexOf`), each with its own unclosed-tag rule while streaming. Session builders: `draftingSession` vs `shapingSession`, each with the same round loop. Three start handlers have the same 409 fallback. `errorText` is defined 4 times. | `shared/draft.ts:20-29` vs `shared/garden.ts:116-148`; `admin/session.ts:83-137` vs `:170-218`; `admin/StudioPage.tsx:382`, `:418`, `:453` | Defer, into A1 |
| A3 | low | Busy-slot checks differ per route. `pin` refuses only during a hand-off. `beginDrafting` checks the slot but never takes it (story 3 rejected this). The comment at line 207 still says two slot kinds; there are three. | `server/middleware.ts:207`, `:366`, `:518-520` | Defer: one slot helper |
| A4 | low | `shared/` and `admin/` import runtime constants (`AGENT_IDS`, `FIELDS`, `SHAPER_*`) from `server/types.ts`. The layering reads backwards: browser code depends on a `server/` path. It is safe today because `types.ts` imports nothing. | `shared/garden.ts:6-17`, `admin/StudioPage.tsx:24-39` | Defer |
| A5 | low | The style differs from the repo and is mixed inside the plugin. The repo uses single quotes and no semicolons (`src/lib/*.ts`). The plugin uses double quotes and semicolons. `server/` and `shared/` indent with tabs, `StudioPage.tsx` and `session.ts` with 2 spaces. No formatter config exists. | `src/lib/`, `admin/StudioPage.tsx`, `server/*` | Accept; lesson P5 |
| A6 | low | The smoke-test idea committed in `49dbd15` breaks story 3's rule. `digital-garden/studio-smoke-test.md` has `stage: ready` with empty `point` and `audience`, and `post: testing-the-studio`. `.studio/` is ignored, so a fresh checkout has no session: status reads `ready`, and the page offers Start shaping for an idea already in EmDash. The shape gate exists only in the UI: `POST /sessions` accepts drafting on an incomplete idea. | `digital-garden/studio-smoke-test.md`, `server/middleware.ts:535-544`, `digital-garden/README.md:13,16` | Fix the file now; defer the server gate |
| A7 | low | Docs still call the studio a prototype: `CLAUDE.md:46`, `plugins/writing-studio/package.json:5`, `docs/plans/2026-12-15-writing-studio.md:8,247`, `admin/styles.ts:1`. These are DW-1 and DW-3, deferred twice because they touch an agent-context file. | `deferred-work.md` DW-1, DW-3 | Fix now |
| A8 | — | INV-1's "a test checks it" is met by a build gate (`package.json:7` runs `scripts/check-no-studio.mjs`, which has its own tests), not by a test run against real build output. Story 1's triage accepted this. | `package.json:7`, `scripts/check-no-studio.test.mjs` | Accept as recorded deviation |
| A9 | — | INV-3's test exercises the gate functions directly (`agent.test.ts:297-310`, `handoff.test.ts:132`). The middleware test asserts the gate it wires in. | `server/middleware.test.ts:779-783` | Accept |

### Behavior run (see Behavior verification)

| # | Sev | Finding | Source | Disposition |
| --- | --- | --- | --- | --- |
| B1 | low | The garden list keeps showing "· shaping…" after an idea is written ready, because the flag follows the session `phase`, which stays `shaping` until Start drafting. | `server/files.ts:141`, `admin/StudioPage.tsx:692` | Fix now (small) |
| B2 | low | The Astro dev toolbar covers the bottom buttons: the first click on "Write to garden file" hit `div#dev-bar-hitbox-above`. | Live run | Defer |
| B3 | low | Inline Markdown (`**bold**`, backticks) shows raw in the thread and draft pane; the EmDash editor renders it. | Live run | Defer |
| B4 | low | At about 555px wide the session header overlaps ("Draft" over "Shape"). | Live run, screenshot `03-smoke-test.png` | Defer |
| B5 | info | Cost. A panel round cost $0.51 (story 2 measured $0.41); Drafter v2 $0.32; shaping $0.19. A stopped turn records no `costUsd`, so the totals undercount. | `.studio/sessions/retro-behavior-test/turns.jsonl` (deleted after the run) | Accept; REQ-25 stays Adam's call |
| B6 | info | In a send-to-all round the Drafter cannot act on the comments of that same round, so it kept a line Clio and the Editor had just warned against. This is the plan's "Panel decision", working as designed. | Story 2 plan, Design Notes "Panel decision" | Accept |

### Process lessons

Session logs were not available, so these come from the plans, the triage logs and the commits only.

- **P1: a recommended follow-up review was skipped.** Story 2's plan asked for one. bmad-loop advanced the story through the operator gate without it. R1 sits in exactly the code the follow-up was meant to read.
- **P2: review depth fell as risk was misjudged.** Story 3 changed about 2,400 lines across the turn loop, the garden writer and the page. It ran as medium risk with one `quick` lens and found 5 issues; stories 1 and 2 found 44 to 53. All three plans carry `warnings: [oversized]`.
- **P3: docs debt deferred by rule, not judgment.** The rule that a review may not edit an agent-context file deferred the same stale `CLAUDE.md` line twice (DW-1, DW-3). Nothing routed it to a human.
- **P4: a verification run's output became real content without a pass to tidy it up.** `49dbd15` kept the smoke-test idea and its first draft, which Adam chose to keep as a real post. The garden file kept the state the test left: ready, with no point or audience. Story 3's rules forbid that state (A6).
- **P5: no formatter.** Separate sessions picked separate styles (A5). A config would settle it once.
- **P6: no build session opened the page in a browser for stories 2 and 3.** Both list that as a residual risk. This retro's live run was the first full click-through; it passed, and found B1 to B4.

## Behavior verification

Run on 2026-12-17 by a sub-agent: dev server on port 4399, Orca's embedded browser, a temporary idea copied from `what-makes-good-architecture`. Spend: 1 shaping round, 1 panel round, 2 Drafter-only turns and 1 hand-off, about $1.02.

| Step | Observed | Result |
| --- | --- | --- |
| `npm run test:run`, `npm run check`, `npm run build` | 318 tests in 21 files pass; 0 errors; "check-no-studio: no Writing Studio code in dist/" | pass |
| Foreign `Origin` on `/__studio/garden`; `/blog` | 403; 200 | pass |
| Garden and Drafts tabs | 6 ideas with statuses; 3 `blog-drafts/` files read only and 1 EmDash draft with Open in editor; no start action | pass |
| Existing handed-off idea `studio-smoke-test` | "in EmDash", read-only, Open in editor renders the body | pass |
| Seed opens the Shape step | Start shaping only, no Start drafting | pass |
| Shaping round, hand edit, notes, write | Fields marked "updated", the edited one "edited by you". `git diff --no-index` equals the preview: `stage: ready`, `tended: 2026-12-17`, three fields, a dated Shaping notes list, the rest unchanged | pass |
| Panel round | Four streams; v1 in about 38 s | pass |
| Live Stop on a Drafter turn | Turn marked "Drafter stopped", partial text kept, no version. First live click of the Stop button (story 1's residual risk) | pass |
| Drafter-only turn | v2 in about 17 s | pass |
| Reload mid-session | Rounds, the stopped turn, v1 and v2 restored | pass |
| Pin v1, re-pin v2, reload | "v2 pinned"; `current.md` equals v2 | pass |
| Create EmDash draft | `blog-drafts/<title-slug>.md` with `title`, `created`, `source: writing-studio`, `garden`; garden `post:` set, `stage` kept; "in EmDash"; composer, pins and create disabled | pass |
| Open in editor | Draft post; body, H2s and a code block render; the duplicate H1 dropped | pass |
| Second hand-off | 409 "This idea is in EmDash…"; first-draft file sha256 unchanged (INV-2) | pass |
| Cleanup | Test post trashed then permanently deleted (GET 404); temp garden file, first draft and session removed; other sessions and the smoke-test post untouched; `git status` shows only pre-existing changes | done |

Not exercised: the failure paths behind R1 and R2 (a disconnect or disk error mid-hand-off), and a missing `EMDASH_TOKEN`. Middleware tests cover the 412 for a missing token.

## Previous-retro follow-through

Nothing to follow through on: no previous retrospective file exists, because this is the first epic in the ticket tree.

## Action items

These are proposals. Nothing was applied: code fixes go through the normal dev loop, and spec changes go through `bmad-agent-po`.

| # | Action | From | Owner | Kind |
| --- | --- | --- | --- | --- |
| 1 | Make the hand-off safe once a post may exist. Before the agent runs, record a pending hand-off (expected slug) in `session.json`. After a disconnect, an abort or a 502, or on `SLUG_CONFLICT`, look the post up with `content_get`/`content_list` by slug and finish the record, first-draft file, lock and garden link from it. Fix the `handoff.ts:146-150` comment to match. Add tests that abort after a `content_create` tool_use and make `writeFirstDraft` throw after the post exists. | R1, R2, R3 | Dev loop (bug-fix story) | Remediation |
| 2 | Fix the stale "prototype" wording in `CLAUDE.md:46`, `plugins/writing-studio/package.json:5`, `docs/plans/2026-12-15-writing-studio.md:8,247` and `admin/styles.ts:1`, then close DW-1 and DW-3. | A7 | Adam (agent-context file) | Remediation |
| 3 | Keep the post (Adam, 2026-12-17: started as a test, kept as a real post). Give `digital-garden/studio-smoke-test.md` a real point and audience, so its `stage: ready` matches the garden README. Optionally retitle the idea and slug away from "smoke test". | A6, P4 | Adam | Remediation |
| 4 | Drop the "· shaping…" label once the garden file is complete, or switch the phase on a ready write. | B1 | Dev loop | Remediation |
| 5 | Split `StudioPage.tsx` by feature: a shaping hook, a drafting/streaming hook and a hand-off hook, with one start helper. In the same pass, merge the trailing-tag parsers and the two session builders, and move the runtime constants from `server/types.ts` to `shared/`. | A1, A2, A4 | Dev loop (refactor story) | Remediation |
| 6 | Use one busy-slot helper in every mutating route, and have `turn()` re-check the lock inside the update chain. Fix the slot comment at `middleware.ts:207`. | A3, R5 | Dev loop, with item 5 or 1 | Remediation |
| 7 | Enforce the shape gate on the server: `POST /sessions` with phase drafting refuses an idea missing a title, point or audience. | A6 | Dev loop | Remediation |
| 8 | bmad-loop must not advance a story whose plan has `followup_review_recommended: true` until the follow-up review runs. | P1 | Adam (bmad-loop config) | Process |
| 9 | Size the review by change volume as well as declared risk. A story over about 1,500 changed lines or one flagged `oversized` gets the thorough lenses. | P2 | Adam (bmad-loop config) | Process |
| 10 | Route deferred agent-context edits (`CLAUDE.md`) to a human at story close, not to the ledger. | P3 | Adam | Process |
| 11 | When an operator keeps a verification run's output as real content, the confirm step checks it against the current rules (here, the garden README's definition of ready). | P4 | Adam | Process |
| 12 | Add a formatter config (Prettier or Biome) matching the repo's style, and format the plugin once. | A5, P5 | Dev loop | Process |
| 13 | For UI stories, include one real-browser click-through in the build's verification. | P6 | Adam (story template) | Process |
| 14 | Replace REQ-25's fixed Opus/Sonnet split with Adam's rule (2026-12-17): each agent runs on the model best suited to its job, weighted accuracy first, then quality, then cost. Reconcile REQ-25 in the epic file through `bmad-agent-po`. Then choose per role from a measured comparison, not a guess. Run a few fixed garden ideas through each candidate model per role and score them against the role's job: the Drafter on voice fidelity to `VOICE.md`/`LEARNED.md`, the Editor on catching what `LEARNED.md` flags, the Skeptic on the point and audience, Clio on hooks and titles, the shapers on returning valid `<proposal>` fields, and the hand-off agent on making the exact gated `content_create`. Record cost per round, and include the stopped-turn cost gap (B5). Keep the `model` field per agent in `AGENTS` (`server/agent.ts:7`) and widen its type beyond `"opus" \| "sonnet"`. | B5, Q2 | Adam decides; dev loop runs the comparison | Spec reconciliation + remediation |

Deferred, not actioned: R4 (an unrelated existing first-draft file is kept), B2 (dev toolbar over buttons), B3 (raw inline Markdown), B4 (narrow header overlap). Accepted deviations: A8 (INV-1 met by a build gate), A9 (INV-3 tested at the gate), B5 (cost; REQ-25 stays Adam's call), B6 (parallel panel, by design).

## Decision records

Approved by Adam on 2026-12-17 and written:

- [Studio agents run locked down on the local Claude Code login](../../plugins/writing-studio/src/server/adr-agent-lockdown.md). Plans of stories 1 and 2; commits `97d7f81`, `c3b4453`; INV-3, INV-4, INV-7.
- [The studio registers only under `astro dev`, and the build fails on any studio code](../../plugins/writing-studio/adr-dev-only-registration.md). Story 1 plan; commit `97d7f81`; INV-1.
- [The panel runs in parallel, and agents return structure as text tags](../../plugins/writing-studio/src/server/adr-parallel-panel.md). Plans of stories 2 and 3; commits `c3b4453`, `0d16389`; REQ-14, REQ-20, REQ-22, REQ-23.

Proposed and not approved: the hand-off order (create the post first, then the first-draft file, the lock and the garden link). Story 2 plan, commit `c3b4453`. Action item 1 changes this code, so a record now would go stale.

## Acceptance verdict

**accepted-with-open-items**: declared criteria. The machine verdict and Adam's decision (2026-12-17) agree.

- All three tickets are done; `pending_tickets` is empty.
- `Done when`, item by item:
  - INV-1: `npm run build` passes "no Writing Studio code in dist/", and the scanner has tests. Met through a build gate (A8).
  - Ready idea through panel, pin and Create EmDash draft; the post opens and renders: met in the live run, and earlier by the operator on story 2.
  - The first-draft file has the front matter, and a second attempt leaves it byte-identical: met live (sha256 unchanged) and in `middleware.test.ts:813`.
  - The middleware refuses `content_publish` and `content_permanent_delete`: met by gate tests (A9) and a live probe recorded in story 2.
  - A seed is shaped to ready, and the diff equals the preview: met live.
  - A reload restores turns, versions, pin and hand-off state; `mock.ts` and `synthetic.ts` are gone: met live and in the tree.
- Requirements: the trace covers all 32 REQs. The live run exercised every user-facing group: lists, sessions, shaping, drafting, hand-off and layout.
- Invariants: INV-1 to INV-9 held in review and in the live run.
- Open items: action items 1 to 13. Action item 1 (R1 to R3) is the most important. It does not break a criterion, because REQ-31 covers a draft that was not created, but it can leave an idea that can never be handed off.

## Open questions

- Answered 2026-12-17: `blog-drafts/testing-the-studio.md` is a real post. It started as a test, and Adam kept it (action item 3).
- Answered 2026-12-17: model per agent follows accuracy, then quality, then cost, chosen per role (action item 14). Which model wins each role is still open until the comparison runs.
- Would EmDash's `content_create` result for a long post (about 3,000 words) arrive cut short? DW-2 is still unverified; both live hand-offs used short posts.
