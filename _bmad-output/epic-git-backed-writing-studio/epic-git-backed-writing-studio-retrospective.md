---
epic: epic-git-backed-writing-studio
date: 2027-01-01
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Writing Studio, git-backed

## Epic summary

Epic: [epic-git-backed-writing-studio.md](epic-git-backed-writing-studio.md), "Adam writes, revises and publishes a post in a git-backed studio". The epic file `status` is still `in-progress`. Closing it is Sofia's job (`bmad-agent-po`), once Adam confirms.

### Tickets

| Ref | Story | Status / state | Risk | Range | Commits |
| --- | --- | --- | --- | --- | --- |
| 1 | Outside agents plant posts | done / done | medium | `e02234f..edc3c8b` (plan `e02234f` → next baseline) | `d0fb96a` (PR #92); range also holds the slicing and planning chores `e57e143`, `b470fd6` |
| 2 | Post list and read-only posts | done / done | medium | `edc3c8b..229f43e` | `229f43e` |
| 3 | Seed saved as commits on a draft PR | done / done | high | `229f43e..4491822` | `4491822` |
| 4 | Shape and Draft with agents | done / done | high | `4491822..75ceece` | `75ceece` |
| 5 | Revise and History | done / done | medium | `75ceece..0729f14` | `0729f14` |
| 6 | Finish and Publish | done / done | high | `0729f14..1862e54` | `1862e54` |
| 7 | Codex behind the secrets proof | done / done | high | `1862e54..HEAD` (`f0a3cb3`, inferred, nothing later has landed) | `0b2cc15`, `23865c1` (operator confirm), `8070642` (follow-up review fixes), `78437f3`, merged in PR #96 |

No ticket is unfinished (`pending_tickets` is empty) and no ticket is still at `built`. Every plan baseline is on `HEAD`'s first-parent history, and the baselines run in the same order as the story refs. Stories 2 to 6 landed as direct commits with no PR of their own, and PR #96 brought them to main along with story 7.

Change volume (`git_evidence.py`, `e02234f..HEAD`): 16 commits, 195 files, +32,136 lines added. Four merges, all four measured, and no binary revisions. By story, in lines added: 1: 6,061 (including about 2,000 lines of planning docs), 2: 2,637, 3: 5,725, 4: 4,710, 5: 4,174, 6: 6,048, 7: 2,781. Each of stories 2 to 6 was one commit of 2,600 to 6,000 lines.

### Trace (`tickets.py trace`)

- REQ coverage: all 102 REQ ids are declared and covered. None is uncovered or dangling, and there is no covers drift.
- INV: INV-1 to INV-10 are declared and none dangles.
- OKR: OKR-1 maps to REQ-88 (story 6), and OKR-2 and OKR-3 map to REQ-89 (story 1), claimed by stories 3 and 5. No OKR is unmapped.
- Plan links: every ticket has a plan and no plan is missing ids.
- `missing_context`: story 3 names `src/server/pr.ts` and `src/shared/garden.ts`, story 4 names `src/admin/agents.ts`, and story 6 names `src/index.mjs` and `src/server/handoff.ts`. None of them exists at `HEAD`. Story 6 deleted all five in `1862e54`, when it removed the old EmDash studio (REQ-102). The trace reports `clean: false` for this reason alone, so the entries' `context` lists are out of date.

### Evidence inventory

| Evidence | State |
| --- | --- |
| Epic file: Requirements, Invariants, OKRs, `Done when` | Present, read in full. Criteria are **declared**. |
| Story files | 6 of 7 present. Story 1 has no story file, because it was built from its plan before the epic was sliced. |
| Plans | 7 of 7, all `status: done` |
| Companions: PRD, architecture, UX, EXPERIENCE.md, DESIGN.md, mockups | Present. Opened only for sections the findings cite. |
| Run folders (`<type>-*/`) | None in the epic folder |
| Epic deferred ledger ([deferred-work.md](deferred-work.md)) | DW-1 and DW-2, both open, both `CLAUDE.md` edits |
| Previous retro | [epic-writing-studio-retrospective.md](../epic-writing-studio/epic-writing-studio-retrospective.md) (2026-12-17, accepted-with-open-items), which has 14 action items |
| Session logs | **Not available.** Process lessons come from the plans' review and triage sections only, and the reasons behind session turns were never checked. |
| Operator evidence | The Codex proof stamp `~/.config/adamslaker.dev/codex-proof.json` holds two passing proofs (2026-12-31, codex-cli 0.180.0, macOS 26.5.2, `gpt-6.3-astra`). `~/.config/adamslaker.dev/agents.json` sets the Skeptic to Codex. `npm run trailer-report` on this `HEAD` reports 0 of 0 post commits since the epic began. Adam confirmed (2027-01-01) that no post has gone Seed → Publish in the studio yet. He did not confirm a real Codex turn in the studio. |

Adam's going-in input: nothing published yet. No focus area was named.

## Findings

Three sub-agents did the work: aggregate views, spec reconciliation, and a `bmad-review` pass (adversarial, edge-case and verification-gap lenses over `e02234f..HEAD`, weighted toward the seams between stories). I reopened the source for the blocking and high findings (R1–R4, S10, S12, B1) myself. Their reports are unverified beyond that. IDs: A = aggregate view, S = spec reconciliation, R = diff review, B = behavior check, P = process.

### Diff review: cross-story seams (verified at source)

| ID | Finding | Source | Disposition |
| --- | --- | --- | --- |
| R1 | After Publish, a save never pushes while the PR is open or ready, and the badge hides the unpushed commits. `badgeState` returns `pr-ready` before it checks `git.unpushed`. So a fix saved after Publish stays local while auto-merge ships the PR without it, and the Publish pane goes blank because the newest commit is no longer `Publish <slug>`. Story 3's "a save with an open PR never pushes" (REQ-19.2) meets story 6's ready PR, and neither story covered the other. | `plugins/writing-studio/src/shared/badge.ts:185-190`, `plugins/writing-studio/src/server/saver.ts:286-310`, `plugins/writing-studio/src/server/publish.ts:65` | **Fix now** |
| R2 | A step change after Publish pushes into the ready, auto-merging PR edits that never went through the preflight. `pushStep` does not check for a ready PR. No test moves a step after `publish()`. REQ-10 (a step change pushes) and REQ-73 (only Publish pushes into the ready PR) conflict here. | `plugins/writing-studio/src/server/saver.ts:288,296` | **Fix now**, after the rule is decided (see Open questions) |
| R3 | A Publish retried after a later commit treats the post as a re-publish and stamps `updatedAt` on a post that was never live. `publishedFile` reads "stage published + `publishedAt` set" as already live. | `plugins/writing-studio/src/server/saver.ts:754-759`, `plugins/writing-studio/src/server/publish.ts:62-66,188` | **Fix now** (together with R1 and R7) |
| R7 | An idle commit or a `/save` can land between the Publish commit and its push. Publish holds a slot, but saves and the idle commit never look at slots. That leads to R3 and to blank progress rows. | `plugins/writing-studio/src/server/saver.ts:585-588`, `plugins/writing-studio/src/server/publish.ts:188-197` | **Fix now** (with R1/R3). Read from the code only; the timing was not reproduced. |
| R4 / S12 | Restore writes `{ ...view.files, ...version }`, so the old front matter comes back, stage included. Restoring an unpublished version of a live post takes it off the site once the PR merges, and the next Publish gives it a new date. It was a deliberate choice, and the page warns (`History.tsx:257-260`), but it conflicts with AD-6 ("the stage only moves up") and REQ-14. Restore also can't remove a file. | `plugins/writing-studio/src/server/saver.ts:475-492`, plan `story-revise-and-history-plan.md:193,244`, arch AD-6 | **Reconcile spec**: Adam decides whether Restore keeps the current `stage`/`publishedAt` |
| R5 | Every commit takes the whole post folder (`add -A -- posts/<slug>`), so a stray large file dropped there is committed as human and pushed. It stays within INV-1. | `plugins/writing-studio/src/server/git.ts:472-476,531,540` | Defer |
| R6 | If Adam types during a Drafter turn, the round is refused with "disk-changed". The draft survives only as an error line, and Keep can't use it. | `plugins/writing-studio/src/server/saver.ts:504-506,557-562` | Defer |
| R8 | The Codex sandbox is `(allow default)` with a short deny list. `~/.config/gh/hosts.yml`, `~/.ssh`, `~/.aws` and `~/.npmrc` stay readable, and the proof has no canaries there. It stays within REQ-76 as written, because Codex runs with no tools (REQ-98), but it is the remaining defense if a Codex version brings tools back. | `plugins/writing-studio/src/server/agents/codex-launch.ts:104-121` | Defer. Consider widening the deny list: any change re-runs the proof. |
| R9–R16 | Minor: DNS rebinding in the link check (`links.ts:103-121`), a preflight-skip window (`publish.ts:191`), a 60 s Codex version cache (`codex-launch.ts:359-372`), no loopback check under `--host` (`middleware.ts:45-50`), dismiss racing a retry (`cards.ts:205,249`), a double Drafter commit after a crash (`turns.ts:142-145`), dev-restart slots (`integration.mjs:57-62`), and `check-no-studio` matching on strings only (`scripts/check-no-studio.mjs:14`) | as cited | Defer / accept |

### Spec-to-implementation reconciliation

About 90 of the 102 REQs look fine. Every invariant has a server-side enforcement point and a test: INV-1 `git.ts:511-548` (one chokepoint, tested at `git.test.ts:136,172-199`), INV-3 `saver.gate` called from every agent entry point, INV-5 the `RULES`/`REWRITES` allowlist (`git.ts:59-114`), INV-7 `redact` (`git.ts:153`), INV-8 `runner.ts:43`/`claude.ts:104-122`, INV-9 `codex.ts:95-108`, INV-6 `check-no-studio`, and INV-10 `posts.ts:65-89`.

| ID | Finding | Source | Disposition |
| --- | --- | --- | --- |
| S3 | The opening Shape ask, which runs on entering Shape, can send the post to an agent before the send notice and settings have loaded (REQ-54). `attempt()` checks only `step`. Story 4 listed this as a known risk, and no test covers the opening ask. | `plugins/writing-studio/src/app/Workspace.tsx:391-398`, `src/app/useAgents.ts:155`, plan `story-shape-and-draft-with-agents-plan.md:357` | **Fix now** |
| S10 | ~~The Codex proof stamp is out of date after `8070642`.~~ **Dropped after a check at source.** The second stamp (2026-12-31 15:51Z) matches the current `launchHash` (`5886efbf…`) and `suiteHash` (`41c909ed…`), computed from `HEAD`. | `~/.config/adamslaker.dev/codex-proof.json`, `codex-launch.ts:170` | Refuted |
| S11 | REQ-36 was reinterpreted. The agents are asked only on moving into Shape; opening a post that is already in Shape shows an Ask button. | plan `story-shape-and-draft-with-agents-plan.md:130` | Reconcile spec |
| S13 / S19 | REQ-12: Publish checks the Revise and Finish gates and the preflight, but not that the step is Publish. This works around story 3's step file being dropped after `finish-writing`'s tags commit (AD-5). | `saver.ts:432-434`, `publish.ts:189-192`, plan `story-finish-and-publish-plan.md:154` | Reconcile spec |
| S14 | REQ-27 says 13 badge states. A 14th, "Checking git…", is shown before git first answers. | `plugins/writing-studio/src/app/parts.tsx:191,209` | Reconcile spec |
| S16 | OKR-1 is ambiguous: both the Finish → Publish step commit and the `Publish <slug>` commit carry `Studio-Step: publish`. | `saver.ts:437`, plan `story-finish-and-publish-plan.md:275` | Reconcile spec (count by the `Publish <slug>` subject) |
| S18 | The Finish → Publish commit never pushes, even with no open PR. This is a deliberate exception to AD-8 that the architecture doesn't record. | plan `story-finish-and-publish-plan.md:290` | Reconcile spec |
| S22 | One unknown settings entry stops every agent, which is stricter than REQ-53's per-agent error. | plan `story-shape-and-draft-with-agents-plan.md:131` | Accept |
| S23 | The architecture's open-questions table still lists the questions stories 2, 6 and 7 answered (media route, `injectRoute`, resume). | `arch-epic-git-backed-writing-studio.md:639-645` | Reconcile spec |
| S6 | INV-8: effort is compared only when Claude Code reports it. | plan `story-shape-and-draft-with-agents-plan.md:133,358` | Accept (limit noted) |
| S9 / S17 | REQ-77, 78, 80, 89, 93 and 100 are enforced only in skill text, and no story-1 REQ has a tagged test. | `.claude/skills/start-writing/SKILL.md`, `finish-writing/SKILL.md` | Accept |
| S15 | REQ-64 (2-line cut) and REQ-69 (crop preview) were checked only by eye, once, before the review patches. | plan `story-finish-and-publish-plan.md:212-213` | Accept |
| S24 | DW-1 and DW-2 are still open: CLAUDE.md lacks the `/__studio` routes, `.studio/step/`, the `draft` stage, and `point`/`audience` (also A20). | [deferred-work.md](deferred-work.md) | **Fix now** (Adam: agent-context file) |
| S25 | Residual risks accepted in the plans: uploaded images keep their metadata (such as a photo's location) and stay public after Remove, repeated passages mark each other's cards stale, and text typed in a card is lost on a crash. | plans `story-finish-and-publish-plan.md:348-351`, `story-revise-and-history-plan.md:241-244` | Defer |
| — | The entries' `context` lists name five files that story 6 deleted (see Trace). | `tickets.py trace` `missing_context` | Reconcile spec (Sofia) |

### Aggregate views

| ID | View | Finding | Source | Disposition |
| --- | --- | --- | --- | --- |
| A1 | Architecture | `app/` and `shared/` import from `server/types.ts` in 14 places, 3 of them runtime constants (`FIELDS`, `AGENT_IDS`). This is the previous retro's item 5 again. | `src/app/Workspace.tsx:4`, `ShapeCard.tsx:5`, `AgentRail.tsx:5`, `src/shared/*.ts`, `src/server/types.ts:1-30` | Defer (refactor story) |
| A2 | Architecture | `madge` finds 3 cycles inside `shared/` (post↔finish, agents→post→finish, post→finish→shape). All the back-edges are type-only. | `src/shared/post.ts:6`, `finish.ts:5,7` | Accept |
| A3 | Architecture | The server imports the site's `postSchema`, so there is one schema, not two. | `src/server/post-files.ts:8,207` | Accept |
| A4 | Duplication | The serial promise-queue idiom is written 4 times on the server and 3 on the client. | `git.ts:414-419`, `saver.ts:227-232,569-574`, `cards.ts:83-91`, `useEditing.ts:173,277,363` | Defer (refactor story) |
| A5 | Duplication | `messageOf`/`errorText` is defined 13 times. | `app/usePublish.ts:25` … `server/agents/cards.ts:37` | Defer (refactor story) |
| A6 | Duplication | The wire error codes are bare strings on both sides, and the `code === "blocked"` handler is copied into 5 hooks. | `app/useAgents.ts:166`, `useCards.ts:155,217`, `saver.ts:88-91` | Defer |
| A7 | Duplication | Three trailing-tag parsers again (`takeProposal`, `splitChangeNote`, `splitReplacement`), one of them inside the front-matter module. This is the previous retro's item 5. | `shared/front-matter.ts:155-185`, `shared/draft.ts:12-21`, `shared/cards.ts:123-142` | Defer |
| A9 | Duplication | Two commit-trailer parsers: the studio's and `trailer-report.mjs`'s, with nothing pinning them together. | `git.ts:262-289`, `scripts/trailer-report.mjs:76-100` | Defer (add a shared fixture test) |
| A10 / A11 | Duplication | Three pollers, duplicated SSE headers, `KNOWN_AGENTS` hard-coded instead of `AGENT_IDS`, and the slug regex and stage order repeated | `app/useAgents.ts:98-103`, `useCards.ts:103-108`, `app/parts.tsx:21`, `shared/post.ts:32` | Fix `KNOWN_AGENTS` in the refactor story; accept the rest |
| A8 | Duplication | Claude and Codex model-check caches are copies. `codex-launch.ts` is a hashed proof source, so extracting the cache disconnects Codex. | `claude.ts:31-32,81-95`, `codex-launch.ts:304-305,359-372` | Accept |
| A12 / A13 | Size | `saver.ts` (770 lines, 5 areas in one factory) and `git.ts` (718 lines: allowlist, types, log parser, `gh` parsers, path asserts). The security-relevant allowlist is buried in the larger file. | `saver.ts:172-754`, `git.ts:23-170` | Defer (split `git-guard.ts` out first) |
| A14 / A15 | Size | `parts.tsx` (378) is a grab-bag. `Workspace.tsx` (494) and `Finish.tsx` (508) are large but each does one job. | `src/app/parts.tsx:24-366` | Defer `parts.tsx`; accept the rest |
| A16 | Size / tests | `StudioApp.test.tsx` is 1,784 lines with 96 tests across 7 features, and its fixtures are copied into `Finish.test.tsx`. | `StudioApp.test.tsx:44-90`, `Finish.test.tsx:36-74` | Defer (add `app-fixtures.ts`, split the file by feature) |
| A17 | Pattern | There is no formatter config. The plugin uses tabs, double quotes and semicolons, `src/lib/posts.ts` uses 2 spaces, single quotes and no semicolons, and the scripts use a third style. This is the previous retro's item 12, not landed. | repo root has no `.prettierrc`/`biome.json`/`.editorconfig` | **Fix now** |
| A18 / A19 | Pattern | The `ws-` CSS rule holds everywhere, and the hand-written route if-chain has one central error mapper. | `studio.css`, `middleware.ts:240-311` | Accept |

### Process (from the plans; no session logs)

| ID | Lesson | Source | Disposition |
| --- | --- | --- | --- |
| P1 | Stories 2 to 6 each landed as one 2,600 to 6,000 line commit with no PR of their own, and `oversized` is set on stories 2, 3, 4, 5 and 7. The seam bugs R1, R2, R3 and R7 sit between story 3's saver and story 6's publish, and no per-story review saw both sides. | `git_evidence.py` ranges, plan front matter | Process: review the seams (for example saver ↔ publish) once the later story lands |
| P2 | The browser runs were not repeated after the review patches in stories 3, 5 and 6. No real `git push`, `gh pr create` or Publish ran against GitHub, and the live upload in story 6 was not run. | plans `story-seed…-plan.md:373,376`, `story-revise…-plan.md:237`, `story-finish…-plan.md:345,348` | Process: after the last review patch, run the browser check again |
| P3 | Story 7 has `followup_review_recommended: true`. The follow-up review ran (`8070642`) but after the operator confirm (`23865c1`), so Adam confirmed code that later changed. The proof was re-run afterwards (S10 refuted). | `story-codex-behind-the-secrets-proof-plan.md:15`, commits `23865c1` → `8070642` | Process: hold the operator gate until the follow-up review is done (previous retro's item 8) |

## Behavior verification

What was exercised on 2027-01-01, at `HEAD` `f0a3cb3`:

- `npx vitest run`: **48 files, 959 tests passed.**
- `npm run check`: **0 errors**, 0 warnings.
- `npm run build`: `astro build` passes, but **`check-no-studio` exits 1** with 17 hits (**B1**). Every hit is the worktree's own absolute path, `/Users/…/finish-writing-studio/` (for example `wrangler.json` `configPath`). No studio code leaked, so INV-6 holds in substance. The check still fails in any worktree whose path contains `writing-studio` (this one) or `__studio`: a false positive in `scripts/check-no-studio.mjs:14`. **Fix now**: match relative to the build root, or strip the project root before matching.
- The live dev server (`astro dev --port 4399`) ran on a non-blog branch:
  - `GET /studio` returned 200.
  - `/__studio/state` returned the `not-blog-branch` read-only badge.
  - `/__studio/posts` listed both posts with stage, step, `outside` provenance and the read-only reason.
  - A well-formed `POST …/save` on a read-only post got **403** "Read-only · on aslaker/finish-writing-studio, not blog/<slug>", with no commit and no change in the working tree.
  - A request from another origin got **403**.
  - History returned 200.
- **Not exercised:** the studio wasn't used in a real browser, and nothing was written. No save, step, agent turn, card, restore, upload or Publish ran: this worktree is not on a `blog/<slug>` branch, and a real Publish would push to GitHub. Adam confirmed that no post has gone Seed → Publish yet. R1, R2, R3 and R7 were found by reading the code and were not reproduced at runtime.

## Previous-retro follow-through

From [epic-writing-studio-retrospective.md](../epic-writing-studio/epic-writing-studio-retrospective.md), Action items (14 items):

| # | Item (owner) | Landed? | Evidence |
| --- | --- | --- | --- |
| 1 | Make the hand-off safe after a disconnect (Dev loop) | **Moot, landed by removal** | Story 6 deleted `server/handoff.ts` and the hand-off flow in `1862e54` (REQ-102) |
| 2 | Fix the stale "prototype" wording in CLAUDE.md, the plugin's package.json, the plan and the admin styles; close DW-1/DW-3 (Adam) | **Partly** | CLAUDE.md and `package.json` no longer say "prototype", and `admin/styles.ts` is gone. `docs/plans/2026-12-15-writing-studio.md:259-285` still describes "the prototype" |
| 3 | Give `digital-garden/studio-smoke-test.md` a real point and audience (Adam) | **Not landed** | `digital-garden/studio-smoke-test.md:2,6,7`: `stage: ready` with an empty `point:` and `audience:` |
| 4 | Drop the "· shaping…" label (Dev loop) | **Moot, landed by removal** | The old `StudioPage.tsx` was removed in `1862e54` |
| 5 | Split `StudioPage.tsx` by feature, merge the trailing-tag parsers, move the runtime constants to `shared/` (Dev loop) | **Partly** | The split landed (`Workspace`, `Finish`, `Revise`, `History`, with hooks). The parsers are three again (A7), and the constants are still in `server/types.ts:9-30` (A1) |
| 6 | One busy-slot helper in every mutating route (Dev loop) | **Mostly** | `server/agents/slots.ts` is used by turn, keep, step, ask, accept, restore, suggest and publish. Save, buffer, idle commit and dismiss take no slot, and that gap is what R6, R7 and R13 come from |
| 7 | Enforce the shape gate on the server (Dev loop) | **Landed** | `saver.ts:404-405` `unmetGate` on a forward step, and `:434` for Publish |
| 8 | bmad-loop must not advance a story with `followup_review_recommended: true` until its follow-up review runs (Adam) | **No evidence found** | No bmad-loop config change in range. Story 7 had the flag, and its follow-up review (`8070642`) came after the operator confirm (`23865c1`), see P3 |
| 9 | Size the review by change volume (Adam) | **No evidence found** | No config change in range. Five stories carry `oversized` |
| 10 | Route deferred CLAUDE.md edits to a human at story close (Adam) | **Not landed** | DW-1 and DW-2 sit open in [deferred-work.md](deferred-work.md) |
| 11 | The confirm step checks kept verification output against current rules (Adam) | **No evidence found** | Nothing in range to test it against |
| 12 | Add a formatter config (Dev loop) | **Not landed** | No `.prettierrc`, `biome.json` or `.editorconfig` (A17) |
| 13 | One real-browser click-through for UI stories (Adam) | **Partly** | Stories 3 to 6 ran headless Chrome or manual runs (for example `story-finish-and-publish-plan.md`, Implementation Notes), but not after the review patches (P2) |
| 14 | Per-role model choice from a measured comparison (Adam, then dev loop) | **Partly** | Each agent has its own provider, model and effort in `plugins/writing-studio/agents.config.json`, with overrides. No measured comparison was found in range |

## Action items

These are proposals. Nothing was applied: code fixes go through the normal dev loop, and spec changes go through `bmad-agent-po`.

| # | Action | From | Owner | Kind |
| --- | --- | --- | --- | --- |
| 1 | **Publish seam fix story.** After Publish, any new commit (save, idle commit or step change) puts the PR back to draft and shows "unpushed". The badge checks `unpushed` before `pr-ready`, and Adam publishes again, which runs the preflight again (Adam's decision, 2027-01-01). Saves and the idle commit wait for the publish slot. A retried Publish dates the post as a first publish unless it is live on main. Tests: save after publish, step after publish, idle commit during publish, retry after a failed push. | R1, R2, R3, R7 | Dev loop (bug-fix story) | Remediation |
| 2 | Restore keeps the current `stage` and `publishedAt` (and `updatedAt`) and brings back the rest. Remove the "takes the post off the site" warning. Adam confirmed this recommendation on 2027-01-01. | R4 / S12 | Dev loop | Remediation |
| 3 | The opening Shape ask waits until settings and the send notice have loaded, with a test. | S3 | Dev loop | Remediation |
| 4 | `check-no-studio` matches only after removing the project root from the path, so `npm run build` passes in a worktree whose path contains `writing-studio`. | B1 | Dev loop | Remediation |
| 5 | Close DW-1 and DW-2: add the `/__studio` routes, `.studio/step/`, the `draft` stage and `point`/`audience` to CLAUDE.md. | S24, A20 | Adam (agent-context file) | Remediation |
| 6 | Add a formatter config and format the plugin once. This carries over the previous retro's item 12. | A17 | Dev loop | Remediation |
| 7 | Refactor story: move the wire types and constants and a typed `ErrorCode` to `shared/`, add one `serial()` helper and one `messageOf`, use `AGENT_IDS` instead of `KNOWN_AGENTS`, merge the trailing-tag parsers, split `git-guard.ts` out of `git.ts`, and split `StudioApp.test.tsx` by feature with `app-fixtures.ts`. Leave `codex-launch.ts` and `codex.ts` alone: they are hashed proof sources (A8). | A1, A4–A7, A10–A13, A16 | Dev loop (refactor story) | Remediation |
| 8 | Add a shared fixture test that pins the studio's trailer parser to `scripts/trailer-report.mjs`. | A9 | Dev loop | Remediation |
| 9 | Reconcile the spec through `bmad-agent-po`. REQ-36: ask only on moving into Shape. REQ-12 / AD-5: Publish checks the post, not the step. REQ-27: the 14th badge state, "Checking git…". OKR-1: count by the `Publish <slug>` subject. AD-8: the Finish → Publish exception. REQ-10 vs REQ-73 after Publish: per item 1. AD-6 / REQ-14: restore, per item 2. Update the arch open-questions table (`arch…md:639-645`). Update the entries' `context` lists that name the files story 6 deleted. | S11, S13, S14, S16, S18, S23, R2, R4 | Adam via Sofia (`bmad-agent-po`) | Spec reconciliation |
| 10 | Complete the epic's Done when: take one real post Seed → merged Publish, check `Studio-Step: publish` on its publish commit, run `npm run trailer-report` (OKR-2 ≥ 90%, OKR-3), and make one real Codex turn in the studio (the Skeptic is set to Codex). Best done after item 1. | Done when | Adam | Open item |
| 11 | Consider adding `~/.config/gh`, `~/.ssh`, `~/.aws` and `~/.npmrc` to the Codex deny list, with canaries in the proof. Any change means a new `npm run proof:codex`. | R8 | Adam decides | Remediation (deferred) |
| 12 | When a story touches a seam an earlier story owns (here story 6's publish over story 3's saver), its review reads both sides, and the plan names the seam. | P1 | Adam (bmad-loop / story template) | Process |
| 13 | Run the browser check again after the last review patch, not only before it. | P2 | Adam (bmad-loop / story template) | Process |
| 14 | Hold the operator gate until the follow-up review is done. This carries over the previous retro's item 8. | P3 | Adam (bmad-loop config) | Process |
| 15 | Carried from the previous retro: give `digital-garden/studio-smoke-test.md` a point and audience (item 3), and remove "prototype" from `docs/plans/2026-12-15-writing-studio.md` (item 2). | prev #2, #3 | Adam | Remediation |

Deferred, not actioned: R5, R6, R9–R16, S25 (accepted residual risks), and A12–A15 beyond item 7. Accepted deviations, so later retros stop flagging them: A2, A3, A8, A18, A19, S6, S9/S17, S15, S22 (see the ADR).

## Decision records

Proposed from the plans. Adam approved three of four on 2027-01-01, and all three are written:

| Decision | Plan / commit | Approved | File |
| --- | --- | --- | --- |
| Publish checks what the post needs, not the recorded step | `story-finish-and-publish-plan.md` Implementation Notes, `1862e54` | Yes | [adr-publish-checks-the-post.md](../../plugins/writing-studio/src/server/adr-publish-checks-the-post.md) |
| Publish progress comes from git and GitHub facts | `story-finish-and-publish-plan.md` Design Notes "Publish", `1862e54` | Yes | [adr-publish-progress-from-facts.md](../../plugins/writing-studio/src/server/adr-publish-progress-from-facts.md) |
| One unknown settings entry stops every agent | `story-shape-and-draft-with-agents-plan.md` Implementation Notes "Settings files", `75ceece` | Yes | [adr-one-bad-setting-stops-all.md](../../plugins/writing-studio/src/server/agents/adr-one-bad-setting-stops-all.md) |
| The editor is CodeMirror holding the raw Markdown, not TipTap (AD-7) | `story-seed-saved-as-commits-on-a-draft-pr-plan.md` Design Notes "Editor", `4491822` | No | not written |

Not proposed: Restore bringing back the stage (S12). It is a spec question pending item 2, not a settled decision.

## Acceptance verdict

**Verdict: accepted-with-open-items. Criteria: declared.** Adam overrode the machine verdict on 2027-01-01.

**Machine verdict: rejected (not accepted).** There are no unfinished tickets: `pending_tickets` is empty and all 7 stories are done. Judged against the epic's `Done when`:

| Done when | State | Evidence |
| --- | --- | --- |
| One post Seed → merged Publish, with `Studio-Step: publish` on main (OKR-1, REQ-88) | **Not met** | Adam: nothing published yet. `git log main --grep='Studio-Step: publish'` is empty |
| Trailer report ≥ 90% `Studio-Author` since the epic landed, and a human-after-agent commit for every published studio post (OKR-2, OKR-3) | **Not measurable yet** | `npm run trailer-report`: 0 of 0 commits |
| `npm run build` passes `check-no-studio`, and the site renders only published posts (INV-6, INV-10) | **Met in substance; the check fails in this worktree** | B1 (a false positive from the path), `posts.test.ts:75-125` |
| No amend, reset, rebase or force-push, and every studio commit touches only its post folder (INV-1, INV-5) | **Met** | the allowlist at `git.ts:59-114` and the chokepoint at `git.ts:511-548`, both tested. No studio-made `blog/<slug>` history exists yet to audit |
| `npm run proof:codex` passed, and an agent set to Codex replied in the studio (INV-9, REQ-76) | **Half met** | The proof stamp matches `HEAD` (S10 refuted). No real studio Codex turn is confirmed |
| The EmDash Studio page and hand-off flow are gone (REQ-102) | **Met** | deleted in `1862e54` |

Requirements: all 102 REQs are traced, with about 90 of them clean. The rest are in Findings (spec reconciliations and the publish-seam defects). Invariants: each one has an enforcement point and a test. R2 can push edits that skipped the preflight into an auto-merging PR. That doesn't break an invariant, but it cuts against REQ-72/73.

**Override:** Adam accepts the build as done, with these tracked open items: action item 10 (the real publish, the OKR checks and the Codex turn), action item 1 (the publish seam fix, to land before the first real publish), and action items 2 to 9.

## Open questions

- **Restore and the stage (R4 / S12):** resolved. Adam confirmed the recommendation on 2027-01-01: keep the current `stage`/`publishedAt`/`updatedAt` (item 2).
- **Does the publish seam fix (item 1) block the first real publish?** It is recommended, because R1 can ship a PR without a fix saved after Publish.
- **R1, R2, R3 and R7 were found by reading the code and were not reproduced at runtime.** The fix story should start with a failing test for each.
- **No session logs:** the reasons behind each session's turns were never checked. Process lessons come from the plans only.
