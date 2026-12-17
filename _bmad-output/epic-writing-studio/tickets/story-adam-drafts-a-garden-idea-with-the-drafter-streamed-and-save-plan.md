---
title: 'Adam drafts a garden idea with the Drafter, streamed and saved'
type: feature
ticket: '1'
created: '2026-12-16'
status: done
baseline_revision: '8d7d03ae502b6f321ad40e3ab2619c31fb5c6708'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - docs/plans/2026-12-15-writing-studio.md
  - plugins/writing-studio/src/admin/StudioPage.tsx
  - plugins/writing-studio/src/admin/mock.ts
  - plugins/writing-studio/src/admin/synthetic.ts
  - plugins/writing-studio/src/index.mjs
  - astro.config.mjs
  - .claude/skills/creating-plugins/references/admin-ui.md
  - digital-garden/README.md
warnings: [oversized]
deferred:
  - summary: >-
      CLAUDE.md still calls the Writing Studio a prototype on synthetic data, and says nothing of the Drafter, its Claude Code login, .studio/sessions/ or the build's no-studio check.
    evidence: |-
      CLAUDE.md line 46 says "Currently a prototype on synthetic data". Story 1 wired the garden and Drafts lists and a real Drafter (Agent SDK, local Claude Code login) through the dev-only /__studio middleware, which keeps sessions in .studio/sessions/<slug>/, and `npm run build` now also runs scripts/check-no-studio.mjs. The fix edits an agent-context file, so the follow-up review deferred it.
    location: >-
      CLAUDE.md:46
    severity: low
---

<intent-contract>

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-32; INV-1, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9

**Problem:** The Writing Studio is a prototype on mock lists and synthetic agents; nothing reads the repo, calls a model or survives a reload.

**Approach:** Add a dev-only Astro integration whose Vite middleware serves `/__studio/*` from Node (garden and draft lists, session files, a streamed single-agent Drafter run through the Claude Agent SDK), and wire the prototype's lists and drafting session to it, keeping its layout and components.

## Boundaries & Constraints

**Always:**
- INV-1: the studio plugin and `/__studio` register only under `astro dev`; `npm run build` fails if `dist/` contains studio code.
- INV-4: every query runs with `strictMcpConfig: true`, no MCP servers, and `settings: { disableClaudeAiConnectors: true }`.
- INV-5: a `/__studio` request whose `Origin` is not the dev server's own origin gets 403.
- INV-6: idea or draft content goes to Anthropic only on Start drafting or Send.
- INV-7: queries get only read tools (`Read`, `Grep`, `Glob`, `Skill`), and `canUseTool` denies everything else; only the middleware writes files.
- INV-8: queries run with `cwd` at the repo root and `settingSources: ['project']`, loading `writing-style`.
- INV-9: `.studio/` is in `.gitignore`.
- Normal site and EmDash admin routes keep answering from workerd under `astro dev`.
- The prototype's layout, styles, components and status model stay; only their data source changes.

**Never:**
- No Clio, Editor or Skeptic, no versions summaries, pin, `current.md` writes beyond creation, or hand-off (story 2). No real shaping or garden-file writes (story 3); the synthetic shaping may stay, labeled as such.
- No session start from the Drafts tab.
- No Anthropic API key; the SDK uses the local Claude Code login.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-01 | Garden list | Fixture folder: 5 ideas, `README.md`, `_template.md` | 5 items with title, seed, point, audience, tended; README and template absent | — |
| REQ-01 | Bad file | One idea with unparseable front matter | That item listed with `error`; others normal | No throw, 200 |
| REQ-03 | Status | Idea with `.studio/sessions/<slug>/`; idea without | `drafting`; the file's `stage` | — |
| REQ-05 | Start | `POST /__studio/sessions {slug}` | Folder with `session.json`, `turns.jsonl`, `current.md` | Unknown slug → 404 |
| REQ-07 | Stream | `POST …/turn {text}` | SSE `delta` events before `done`; user and agent turns appended to `turns.jsonl` | — |
| REQ-08 | Stop | `POST …/stop` during a turn | Query aborted; SSE `stopped`; turn saved with `stopped: true` and partial text | No running query → 200 no-op |
| REQ-09 | Resume | Second turn | Query gets `resume` = SDK session id saved in `session.json` | — |
| REQ-10 | Failure | Query stub throws | SSE `error`; turn saved with `error`; next turn runs | — |
| INV-5 | Cross origin | `Origin: https://evil.example` | 403 | — |

</intent-contract>

## Code Map

- `astro.config.mjs` -- registers `writingStudioPlugin()` with `plugins: isDev ? [...] : []`, `isDev = process.argv.includes('dev')`. Line 42 is the one `astro check` error today (`format` widens to `string`).
- `plugins/writing-studio/src/index.mjs` -- plugin descriptor plus `createPlugin()`; the `format: "native"` literal needs a `/** @type {const} */` cast. `plugins/writing-studio/package.json` exports `.` and `./admin`.
- `node_modules/emdash/dist/astro/index.mjs` (read only) -- `emdash()` reads `config.plugins` once into `pluginDescriptors`; no hook lets another integration add plugins. This settles the registration decision (Design Notes).
- `node_modules/astro/dist/core/config/vite-load.js` (read only) -- Astro imports `astro.config.mjs` with Node's native `import()` first. Node strips types from `.ts` outside `node_modules` (Node ≥22.18), so a `.mjs` integration may `import()` the `.ts` server files lazily.
- Vite 8.4: `hostValidationMiddleware` runs before `configureServer` middlewares, which covers DNS rebinding. The studio checks `Origin` only.
- `plugins/writing-studio/src/admin/StudioPage.tsx` -- keep `SessionBar`, `DraftPane`, `ThreadPane`, `IdeaCard`, `StatusBadge`, `StatusLegend`, `Steps`, `StartRow` (it already carries the REQ-11 notice) and `styles.ts`. Replace the fake `stream` state and its effect, `stop`, `startDrafting`, the drafting branch of `send`, `statusOf`, and the Drafts rows at ~401-434 (`href="#"`). The shaping branch, `ProposalCard` and `writeToGarden` stay synthetic (story 3).
- `plugins/writing-studio/src/admin/mock.ts` -- delete `garden` and `drafts`. Keep `Agent`, `AgentReply`, `agents`, `ShapingProposal`, `shapingProposals`, `titleOptions`; `synthetic.ts` imports `GardenItem` and `titleOptions` from here.
- `@emdash-cms/admin` (via emdash 1.7.1) -- runtime export `fetchContentList('posts', { status: 'draft' })` returns `{ items: ContentItem[] }` (`id`, `slug`, `data.title`, `updatedAt`) with the admin cookie. The editor route is `/_emdash/admin/content/posts/<id>`.
- `@anthropic-ai/claude-agent-sdk@0.3.348` (to install) -- `query({ prompt, options })` → async iterable of `SDKMessage`. Options confirmed in `sdk.d.ts`: `abortController`, `resume`, `cwd`, `settingSources`, `strictMcpConfig`, `settings` (`disableClaudeAiConnectors`, `disableAllHooks`), `mcpServers`, `tools`, `allowedTools`, `canUseTool` (returns `{behavior:'deny', message}`), `skills`, `model`, `includePartialMessages`, `systemPrompt: {type:'preset', preset:'claude_code', append}`. `stream_event` carries `event` (a Messages API stream event), `parent_tool_use_id` and `session_id`; `result` has `subtype` `success` or an error subtype. Peers `zod@4.6.7` and `@modelcontextprotocol/sdk@1.32.2` are already installed.
- `.claude/settings.json` -- project hooks run `bmad-loop relay …` on every session event; studio queries turn them off (Design Notes).
- `vitest.config.ts` -- `include` covers only `src/**` and the environment is jsdom.
- `.github/workflows/pr-validation.yml`, `deploy.yml` -- both run `npm run build`.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `package-lock.json`, `.gitignore` -- `npm i -D @anthropic-ai/claude-agent-sdk@0.3.348 yaml@^2.9.1` (exact SDK pin); `build` becomes `astro build && node scripts/check-no-studio.mjs`; ignore `.studio/` -- INV-9, INV-1.
- [x] `plugins/writing-studio/src/server/types.ts` -- wire types used by both server and browser: `GardenItem` (with `status`, `error?`), `DraftFile`, `TurnLine`, `SessionFile`, `SessionView`.
- [x] `plugins/writing-studio/src/server/files.ts` -- `listGarden(root)`, `listBlogDrafts(root)`, `deriveStatus(stage, hasSession)`, `createSession`, `readSession`, `appendTurn`, `saveSdkSessionId`. Read the disk fresh on every call -- REQ-01, REQ-03, REQ-04, REQ-05.
- [x] `plugins/writing-studio/src/server/agent.ts` -- `drafterOptions({ root, resume, abortController })`, `drafterPrompt({ gardenText, message, resuming })`, `runTurn({ prompt, options, query, onDelta, onReset })` → `{ text, sdkSessionId, outcome: 'done'|'stopped'|'error', error? }` -- INV-4, INV-7, INV-8, REQ-07 to REQ-10.
- [x] `plugins/writing-studio/src/server/middleware.ts` -- `createStudioMiddleware({ root, query })` as a connect handler `(req, res, next)`: origin check, the routes, one `AbortController` per running session, SSE, and Stop on client disconnect -- REQ-05 to REQ-10, INV-5.
- [x] `plugins/writing-studio/src/server/integration.mjs`, `plugins/writing-studio/package.json` -- `writingStudioDev()`: in `astro:config:setup`, only when `command === 'dev'`, add a Vite plugin (`enforce: 'pre'`, `configureServer`) that mounts the middleware. It lazy-imports `./middleware.ts` and the SDK on the first `/__studio` request. Export `./dev`, add the `@emdash-cms/admin` peer, and drop "Mock data only" from the description -- INV-1.
- [x] `plugins/writing-studio/src/index.mjs`, `astro.config.mjs` -- cast `format` as const (fixes the `astro check` error); add `writingStudioDev()`; keep the `process.argv` check for the EmDash plugin, with a one-line comment giving the reason -- INV-1.
- [x] `scripts/check-no-studio.mjs` -- export `findStudioCode(dir)`, which walks `dist/` for `writing-studio`, `__studio` and `emdash-writing-studio`. Run as a script, it exits 1 naming each file with a hit and exits 0 when there are none -- INV-1.
- [x] `plugins/writing-studio/src/admin/api.ts` -- browser client: `getGarden`, `getDrafts`, `getSession`, `startSession`, `sendTurn(slug, text, handlers)` (an SSE reader over `fetch`), `stopTurn`.
- [x] `plugins/writing-studio/src/admin/mock.ts` -- delete `garden` and `drafts`; re-export `GardenItem` (and a `DraftItem` that fits the Drafts tab) from `../server/types.ts`.
- [x] `plugins/writing-studio/src/admin/StudioPage.tsx` -- wire to the API per Design Notes "UI"; keep the layout and components -- REQ-01 to REQ-04, REQ-06 to REQ-11, REQ-32.
- [x] `vitest.config.ts`, `plugins/writing-studio/src/server/{files,agent,middleware}.test.ts`, `scripts/check-no-studio.test.mjs` -- extend `include` to `plugins/**` and `scripts/**`; server tests start with `// @vitest-environment node`, use temp dirs from `fs.mkdtemp` and a stub `query`, and cover every I/O matrix row plus the options builder and the checker.

**Acceptance Criteria:**
- REQ-02: The studio shall render one `StatusBadge` value per idea, from the server's `status`, in both the list and the idea card.
- REQ-04: WHEN Adam opens the Drafts tab, the studio shall list `blog-drafts/` files (title, created date) and EmDash drafts linking to `/_emdash/admin/content/posts/<id>`, with no session action.
- REQ-06: WHEN Adam reloads with a session open, the studio shall reopen that idea and show every earlier turn.
- REQ-11: The studio shall show "Sends … to Anthropic" beside Start drafting and beside Send.
- REQ-32: WHILE a session is open, the session bar, document pane and conversation pane shall fit one screen.
- INV-1: WHEN `npm run build` runs, the check script shall find no studio code in `dist/`.
- INV-1: The studio plugin and `/__studio` shall be absent unless Astro runs `dev`.

## Implementation Notes

- Baseline (2026-12-16): `baseline_revision` moved from `e37ff15` (set at planning) to HEAD `8d7d03a` before any code change. `8d7d03a` only installs bmad-loop (959 files) and is not part of this story; diffing from `e37ff15` would bury the story's changes.
- Registration (settled 2026-12-16, see Design Notes): EmDash 1.7.1 reads `plugins` once and has no hook for another integration to add one, so the EmDash plugin keeps `process.argv.includes('dev')` and `writingStudioDev()` checks `command === 'dev'`. `scripts/check-no-studio.mjs` guards both. Checked by forcing the plugin into a build (`astro build --mode dev` puts `dev` in argv): the checker exits 1 naming `admin-registry.*.js` and `middleware_*.mjs`; the normal `npm run build` passes it.
- Additions beyond the letter of the plan: (1) `runTurn` also counts a `success` result with `is_error: true` as an error, since the SDK reports login and API failures that way; (2) a garden file whose name fails `^[a-z0-9][a-z0-9-]*$` lists as an error row, because it could never start a session; (3) `words` skips bare Markdown syntax (`##`, `-`); (4) `api.ts` also exports `getEmDashDrafts()` (the `fetchContentList` call) and `StudioApiError`; (5) `GardenItem` is the readable idea and `GardenEntry = GardenItem | GardenFileError`, so `synthetic.ts` keeps importing `GardenItem` unchanged; (6) `DraftPane` renders `#`/`##`/`###` one-line headings and keeps single line breaks, and shows an empty state before v1; (7) `StartRow` takes `disabled`, `variant` and `notice`, so the synthetic Shape row says nothing leaves the machine; (8) shared test helpers live in `src/server/test-fixtures.ts`.
- While a turn streams, the page shows the text as the next version tab (v n+1); a stopped or failed turn drops it on reload, since only finished turns become versions.
- Review fixes: a resumed turn that fails with "No conversation found" clears the saved `sdkSessionId`, so the next turn starts fresh with the garden file; unexpected server errors are logged with `console.error`; a send that never reached the server puts the text back in the composer; problem messages have `role="alert"`; `emptySession`/`draftingSession` moved to `admin/session.ts`; the synthetic drafting functions are deleted from `synthetic.ts`. `PanelPicker` stays in `StudioPage.tsx`, unrendered, for story 2.
- Verification 2026-12-16: 50 new tests (136 total, 14 files) pass; `npm run check` 0 errors; `npm run build` passes the check. Dev server: `/__studio/garden` lists the 5 ideas, `Origin: https://evil.example` gets 403, `/blog` 200 and `/_emdash/admin` 302 from workerd. Live Drafter, 3 Opus turns on `what-makes-good-architecture`: turn 1 stopped mid-stream over curl (167 `delta`, 5 `reset`, `stopped`; saved with `stopped: true` and 2600 chars), turn 2 resumed and ended `done`, turn 3 sent from the page streamed into a v2 tab; one `sdkSessionId` throughout. In the browser: real ideas and statuses, Drafts tab with `blog-drafts/` and an EmDash draft row linking to `/_emdash/admin/content/posts/<id>` (a temporary local draft, deleted after), a reload restored the open session, and the session page did not scroll (scrollHeight = viewport). The test session and draft were deleted afterwards. The page's Stop button was not clicked live (turn 3 finished first); Stop is covered by curl and the middleware tests.
- Parent verification 2026-12-16: re-ran `npx vitest run plugins/writing-studio scripts`, `npm run test:run` (137 pass), `npm run check` (0 errors) and `npm run build` (check script: no studio code). A dev server on port 4399 gave 5 ideas, 2 drafts, 403 for a foreign `Origin` on GET and POST, 404 for `/__studio/sessions/..%2F..%2Fetc`, `/blog` 200 and `/_emdash/admin` 302. Matrix audit: every I/O row has a passing test. For REQ-01 Bad file, added a middleware test asserting `GET /garden` answers 200 with the broken file listed with `error` (that row was covered only at `listGarden` level before). `pg` in the lockfile is an optional peer entry npm re-resolved, not a new dependency.
- Follow-up review fixes (2026-12-16): `draftTurn` now clears the streamed text after `loadSession` returns, not before, so the draft pane no longer falls back to the previous version (or "No draft yet") while the saved turns load. `loadSession` catches its own errors, so the stream always clears. New tests: `admin/StudioPage.test.tsx` renders the page with `./api` mocked and covers a refused send (alert, text back in the composer) and a saved Drafter failure (shown on its turn, composer empty). A mutation that drops the guard fails it. `middleware.test.ts` now also checks that a resumed turn failing for an ordinary reason keeps `sdkSessionId`, and that the next turn resumes it with the message alone.

## Plan Change Log

## Review Triage Log

### 2026-12-16 — Review pass
- verdicts: 52 findings — high 0, medium 7, low 35, false 9, maybe-false 1
- findings:
  - `[low]` `[reject]` blind-hunter: Drafter has no `maxTurns`/budget cap — Real, but every turn is interactive: Adam is watching with Stop, and a disconnect aborts. Nothing in the prompt invites a tool loop, and a cap guards a runaway never seen.
  - `[low]` `[reject]` blind-hunter: Read/Grep/Glob are pre-approved for any path, so the Drafter could read `.dev.vars` and send it to Anthropic — Real capability (unscoped `allowedTools`). But only Adam's own messages and repo files reach the agent, `.dev.vars` holds only `SITE_URL` today, and scoped allow/deny rules add rule complexity that needs separate verification. Noted on story 2, which adds the EmDash token to `.dev.vars` (`tickets.py note`).
  - `[medium]` `[patch]` blind-hunter: later turns resume a saved id even when no turn finished, and a resume that fails stays failed — Verified with SDK 0.3.348. Resuming a missing session yields `result` `error_during_execution` "No conversation found with session ID", and the middleware kept the dead id, so every later turn failed (transcripts expire after 30 days by default). Fixed: such a turn clears `sdkSessionId`, and the next turn starts fresh with the garden file. Middleware test added.
  - `[low]` `[reject]` blind-hunter: a half-created session folder, a corrupt `session.json` or a dead id leaves the idea stuck with no reset — The dead-id case is fixed above. The rest needs a disk error between `mkdir` and the atomic temp-and-rename writes, or a hand edit. Unlikely, and the fix (temp dir and rename, or treating a folder without `session.json` as no session) adds branches.
  - `[low]` `[reject]` blind-hunter: `runTurn` doesn't track `result` (no result → done, empty text → empty version, Stop right after the result → stopped) — The SDK always ends a normal run with `result` and throws on a crash. An empty final Drafter message, or a Stop landing in the gap after `result`, is rare. The guards add branches for states not seen.
  - `[low]` `[patch]` blind-hunter: a failed send clears Adam's message — Real: `send()` clears the composer before the request. Fixed: the "didn't go through" branch restores it with `setMessage((m) => m || text)`.
  - `[low]` `[reject]` blind-hunter: a turn keeps running after Adam navigates to another admin page, with no Stop and a 409 on Send — Real but benign: the turn finishes and is saved, and a reload shows it. Fixing it means an abort signal through `sendTurn` plus an unmount effect, for an uncommon flow.
  - `[low]` `[reject]` blind-hunter: the optimistic reply shows "wrote vN" until `loadSession` returns, and keeps showing it if that fails — The flicker lasts one local round trip. It only sticks when the dev server is gone, and then an error is shown. Reordering would leave the page streaming forever on the same failure.
  - `[low]` `[reject]` blind-hunter: the build-check markers are too broad (a `writing-studio` slug) and too narrow (the SDK name) — No content in `dist/` contains the marker today; the blog renders on the Worker, not in `dist/`. A false positive fails loudly and names the file. The leaked-code markers caught the forced leak (`admin-registry`, `middleware_*`). Narrower markers could miss the plugin id.
  - `[medium]` `[patch]` blind-hunter: the browser half (`api.ts`, `draftingSession`) and the dev gate (`integration.mjs`) have no tests — Added `admin/api.test.ts` (`sendTurn` against the real middleware: delta, reset, done, stopped via `stopTurn`, error; and `getEmDashDrafts` mapping), `admin/session.test.ts` (`draftingSession` moved to `admin/session.ts`) and `server/integration.test.ts` (command gating).
  - `[low]` `[patch]` blind-hunter: unexpected server errors are never logged — Fixed: the top-level catch and `turn()`'s catch `console.error` any error that isn't a `StudioError`.
  - `[false]` `[reject]` blind-hunter: the plugin package doesn't declare the SDK or `yaml` — It is a local `file:` package that resolves from the repo root, where both are root devDependencies (the plan's choice). `npm run dev` always has devDependencies.
  - `[low]` `[reject]` blind-hunter: EmDash drafts list only the first page — A personal blog with more EmDash drafts than one page is unlikely. A cursor loop adds code for a case that doesn't exist.
  - `[low]` `[reject]` blind-hunter: one unreadable `blog-drafts/` file fails the whole Drafts list — A local git checkout rarely has unreadable files. The fix restructures the per-file try and its fallback.
  - `[low]` `[patch]` blind-hunter: problem messages aren't announced, and disabled error rows can't be focused — Fixed: the start-row and conversation problem messages have `role="alert"`. The disabled rows still expose their text to screen readers.
  - `[false]` `[reject]` blind-hunter: ticket inconsistencies (two INV-1 ACs, empty change log, `deferred: []`, wrapper renamed) — Plan file only, with no defect in the code. The wrapper rename follows the current template, and the intent text inside it is unchanged.
  - `[low]` `[reject]` edge-case-hunter: a crash after `mkdir` leaves a session folder with no `session.json`, stuck forever — Same root cause and reasoning as the stuck-session row above.
  - `[low]` `[reject]` edge-case-hunter: a partial last line in `turns.jsonl` swallows the next append — This needs a crash in the middle of one small `appendFile`. Unlikely, and the fix adds a guard.
  - `[low]` `[reject]` edge-case-hunter: `readSession` runs before the running-lock check, so a concurrent turn can start a fresh SDK session — The UI hides Send while a turn runs, so this needs two tabs racing within milliseconds of a turn ending. Even then the result is a fresh session, not data loss.
  - `[low]` `[reject]` edge-case-hunter: a client that disconnects before the close listener is attached leaves the turn running — The window is a few local reads, milliseconds long. The turn still finishes and is saved.
  - `[low]` `[reject]` edge-case-hunter: a Stop that arrives before the AbortController is registered is ignored — The window is milliseconds of request parsing, shorter than any human click after Send.
  - `[maybe-false]` `[reject]` edge-case-hunter: after an abort the SDK may yield a non-success `result`, saving a Stop as an error — The live run stopped mid-stream ended `stopped`, which contradicts this for that timing. Settling it needs aborts at other points, such as during a tool call. If true it is only low: the turn reads "failed" and the next message works.
  - `[low]` `[reject]` edge-case-hunter: an empty last Drafter message becomes an empty version — Same reasoning as the `runTurn` result-tracking row.
  - `[medium]` `[patch]` edge-case-hunter: a saved id that can't be resumed makes every later turn error — Same root cause as the resume row; fixed there.
  - `[low]` `[reject]` edge-case-hunter: Read/Grep/Glob auto-allowed for any path — Same as the read-scope row; noted for story 2.
  - `[low]` `[reject]` edge-case-hunter: EmDash drafts pagination ignored — Same as the first-page row.
  - `[low]` `[reject]` edge-case-hunter: `listBlogDrafts` `readFile` sits outside `try` — Same as the unreadable-draft row.
  - `[low]` `[patch]` edge-case-hunter: a failed send loses Adam's typed text — Same root cause as the failed-send row; fixed there.
  - `[low]` `[reject]` edge-case-hunter: a failed `loadSession` leaves "wrote vN" showing — Same as the optimistic-reply row.
  - `[low]` `[reject]` edge-case-hunter: the build check fails on a post slug containing `writing-studio` — Same as the marker row.
  - `[low]` `[patch]` edge-case-hunter: `firstDraft` and `draftRound` in `synthetic.ts` have no callers — Deleted, with `DraftResult` and `commentFor`; shaping and `gardenPreview` stay.
  - `[low]` `[reject]` edge-case-hunter: a published idea with a session stays hidden behind Start drafting until a 409 — In story 1, sessions only come from Start drafting, and `published` is set by hand after story 2's hand-off, so no such idea exists. Start drafting's 409 path still opens the session.
  - `[low]` `[reject]` edge-case-hunter: `astro build --mode dev` registers the EmDash plugin through the `process.argv` check — Known and accepted by the story's registration decision. `npm run build` (used by CI and deploy) runs the check script, which caught exactly this in a forced test.
  - `[medium]` `[patch]` verification-gap: `sendTurn`'s SSE parser is never run by a test — Added `admin/api.test.ts` against the real middleware.
  - `[medium]` `[patch]` verification-gap: `draftingSession` has no test — Moved to `admin/session.ts`; `admin/session.test.ts` covers the 8-turn sequence (versions, stopped and error replies).
  - `[low]` `[patch]` verification-gap: `getEmDashDrafts` has no test for its filter or editor link — Covered in `admin/api.test.ts` with `@emdash-cms/admin` mocked.
  - `[medium]` `[patch]` verification-gap: the middleware tests check only part of the lockdown, and nothing on resumed turns — Added an `expectLockedDown` assertion (`settingSources`, `strictMcpConfig`, `mcpServers`, `settings`, `tools`, `allowedTools`, `canUseTool`) on both the first and the resumed call.
  - `[low]` `[patch]` verification-gap: the `listBlogDrafts` fallback for unreadable front matter is untested — Added a `files.test.ts` case.
  - `[false]` `[reject]` intent-alignment: the browser-surface REQs have no automated test — The story's own Verification table sets "Manual, dev server" as the check for those rows, and the manual checks were run and recorded in Implementation Notes.
  - `[medium]` `[patch]` intent-alignment: the shipped SSE parser in `sendTurn` is untested — Same root cause as the verification-gap `sendTurn` row; fixed there.
  - `[low]` `[reject]` intent-alignment: real SDK abort and resume are only stubbed, and resume context isn't evidenced — The live run stopped a turn and resumed with one unchanged `sdkSessionId`, and the probe confirmed the failure mode. Proving the model used earlier context needs more paid turns, and the resume option is asserted in tests.
  - `[false]` `[reject]` intent-alignment: INV-1's "automated test" is met by a build gate — The check runs on the real `dist/` in every `npm run build` (PR validation and deploy) and fails the build. That is an automated test of the build output, and its scanner has its own tests.
  - `[low]` `[patch]` intent-alignment: `integration.mjs` dev-only gating has no test — Added `server/integration.test.ts` (build/preview/sync never call `updateConfig`; dev adds one `apply: "serve"`, `enforce: "pre"` plugin).
  - `[false]` `[reject]` intent-alignment: a test encodes "published wins over a session", against REQ-03's literal wording — The epic's status model orders published after drafting and in EmDash, and the story binds "must not change the prototype's status model", which put published first. So published-wins is the only reading consistent with both.
  - `[low]` `[reject]` intent-alignment: REQ-06 restore needs status `drafting`, so a published idea with a session doesn't reopen on its own — Same as the published-session row.
  - `[false]` `[reject]` intent-alignment: the Verify line says "opens a ready idea" but none exists — The story's decision lets the Drafter run on any idea. Which ideas are ready is garden content, not code.
  - `[false]` `[reject]` intent-alignment: a reload mid-reply cancels the running reply — The Verify sequence is Stop, then reload, then restore, which works. "Survives a reload" is met by the saved turns; disconnect-as-Stop is the plan's documented design.
  - `[low]` `[reject]` intent-alignment: the read tools can reach any file under the root — Same as the read-scope row; noted for story 2.
  - `[low]` `[reject]` intent-alignment: only the first page of EmDash drafts — Same as the first-page row.
  - `[false]` `[reject]` intent-alignment: Pin and Create EmDash draft are hidden and components were tweaked — Those are story 2 actions that would otherwise fake a hand-off; the components stay in code behind optional props. The heading, line-break and empty-state changes render real Drafter Markdown, which is "wiring to real data".
  - `[low]` `[reject]` intent-alignment: the page's Stop button was never clicked live — Stop is covered by the live curl stop, the middleware tests and the new `api.test.ts` stop via `stopTurn`. The button's `onClick` → `stop()` → `stopTurn(slug)` wiring was inspected. Recorded as a residual risk rather than spending another Opus turn.
  - `[false]` `[reject]` intent-alignment: the intent wrapper was renamed from `frozen-after-approval` to `intent-contract` — Plan file only; the text inside is unchanged and the rename follows the current plan template.

### 2026-12-16 — Review pass (follow-up)
- verdicts: 44 findings — high 0, medium 3, low 32, false 8, maybe-false 1
- findings:
  - `[low]` `[reject]` blind-hunter: once a dead resume id is cleared, the fresh turn gets the garden file but not the latest version, so "Tighten it up" yields a new post — Real: `drafterPrompt` sends the garden text and the message when `sdkSessionId` is gone. Reaching it with versions to lose takes a transcript that expired after about 30 days. A first turn stopped before a transcript exists has no version yet. The fix adds a prompt branch (the latest version) and a retry. Same root cause as intent-alignment's "Drafter loses memory on recovery".
  - `[low]` `[reject]` blind-hunter: a folder without `session.json` leaves an idea stuck in "drafting", and a failed session load has no Retry — carried: same as the stuck half-created session row. `sessionSlugs` still counts folders and `createSession` still has no rollback. The Retry part is edge-case-hunter's load-failure row below.
  - `[low]` `[reject]` blind-hunter: a published idea's session doesn't reopen after a reload — carried: same as the published-idea-with-a-session row. `deriveStatus` and the `status === "drafting"` reopen are unchanged, and Start drafting's 409 path still opens the session.
  - `[low]` `[reject]` blind-hunter: a cut-short `turns.jsonl` line swallows the next append, and the test adds the newline by hand — carried: same as the partial-line row; `appendTurn` is unchanged.
  - `[low]` `[reject]` blind-hunter: Read/Grep/Glob are pre-approved for any path, including outside the repo — carried: same as the read-scope row (unscoped `allowedTools`), noted on story 2.
  - `[low]` `[reject]` blind-hunter: no `maxTurns` or budget cap, and the cost of a turn isn't recorded — carried: same as the no-cap row. Recording cost per turn serves REQ-25, which the intent puts in story 2.
  - `[medium]` `[patch]` blind-hunter: `StudioPage.tsx` has no page-level test (restore, 409 fallback, giving the message back, streamed N+1, stopped and failed display) — Same root cause as verification-gap's "didn't go through" gap. Added `admin/StudioPage.test.tsx` (React Testing Library, `./api` mocked). It opens a drafting session restored from `getSession`, then covers a refused send (alert, message back in the composer) and a saved Drafter failure (shown on its turn, composer empty). Streaming and Stop stay manual checks, as the story's Verification table sets.
  - `[low]` `[reject]` blind-hunter: the build-check markers are too broad (`writing-studio` in site content) and too narrow (the SDK name) — carried: same as the marker row. `STUDIO_MARKERS` is unchanged and `npm run build` passes.
  - `[low]` `[defer]` blind-hunter: docs are stale. CLAUDE.md still calls the Writing Studio "a prototype on synthetic data" and says nothing of the Drafter, its Claude Code login, `.studio/sessions/` or the build check — Real at `CLAUDE.md:46`. The fix edits an agent-context file, so it is deferred. The `.dev.vars.example` part needs nothing, since there's no API key by design, and the `astro.config.mjs` comment is cosmetic.
  - `[low]` `[patch]` blind-hunter: the draft pane falls back to the previous version, or "No draft yet", between the end of a turn and the session reload — Real: `draftTurn` cleared `streams[slug]` before `await loadSession`. Fixed by clearing it after `loadSession`, which catches its own errors, so the stream always clears. The "wrote vN" label part is the carried optimistic-reply row.
  - `[low]` `[reject]` blind-hunter: `getEmDashDrafts` reads only the first page, never refreshes, and has no word count — carried: same as the first-page row.
  - `[low]` `[patch]` blind-hunter: error rows are disabled buttons that keyboard users can't reach — carried: same as the problem-messages row. The alerts were fixed then; the disabled rows were kept, and their text is still exposed to screen readers. No further change.
  - `[low]` `[reject]` edge-case-hunter: a `createSession` write that fails after `mkdir` leaves the idea stuck — carried: same as the stuck half-created session row.
  - `[low]` `[reject]` edge-case-hunter: a partial last line in `turns.jsonl` swallows the next turn — carried: same as the partial-line row.
  - `[low]` `[reject]` edge-case-hunter: a throw after the user turn is saved (garden file gone, `appendTurn` failing) saves no agent turn, so the page says "didn't go through" and a re-send duplicates the user turn — Real (`middleware.ts:115-147`): the catch sends `error` without saving an agent turn. It needs the garden file to vanish between Start drafting and its first turn (a renamed file also drops the idea from the list), a disk error, or a dev-server restart mid-turn. Covering every throw site means writing an error turn from the catch path, a new write that can itself fail.
  - `[low]` `[reject]` edge-case-hunter: `readSession` runs before the running check, so a second tab can start a fresh SDK session — carried: same as the `readSession`/lock race row.
  - `[low]` `[reject]` edge-case-hunter: a client that disconnects before the close listener is attached leaves the turn running — carried: same as the disconnect row.
  - `[low]` `[reject]` edge-case-hunter: a Stop that arrives before `running.set` is ignored — carried: same as the early-Stop row.
  - `[maybe-false]` `[reject]` edge-case-hunter: a non-success `result` after an abort saves a Stop as an error — carried: same as the earlier maybe-false row. If true it is only low.
  - `[low]` `[reject]` edge-case-hunter: a `done` turn with no text becomes an empty version — carried: same as the empty-reply row.
  - `[low]` `[reject]` edge-case-hunter: no `maxTurns`, budget or server-side timer — carried: same as the no-cap row.
  - `[false]` `[reject]` edge-case-hunter: under `server.https` the missing Host header gives 403, and the SSE `Connection` header throws on HTTP/2 — `astro.config.mjs` sets no `server.https`, so the dev server is plain HTTP/1.1 and every request carries `Host`. The project never reaches the trigger.
  - `[low]` `[reject]` edge-case-hunter: a send refused before saving, when the last saved turn is an older Drafter error, shows nothing and drops the message — Real: `StudioPage.tsx` reads only the last turn. The refusal needs a 409 from a second tab, or a deleted session folder, right after a failed turn. With the dev server down `getSession` fails too and the text comes back. The fix adds a turn-count comparison.
  - `[low]` `[reject]` edge-case-hunter: switching ideas while a send fails puts the text in the other idea's composer — Real, as `message` is page-wide. A refused send answers within milliseconds of Send, faster than a click on another idea. The fix adds a slug guard.
  - `[low]` `[reject]` edge-case-hunter: a session load that fails once has no Retry until a reload — Real: the effect keys on `[openSlug, opened]`. It needs the dev server to fail at that moment, the problem text says so, and a reload recovers. A Retry control adds UI and state.
  - `[low]` `[reject]` edge-case-hunter: a failed turn followed by a failed `loadSession` leaves "wrote vN" — carried: same as the optimistic-reply row.
  - `[low]` `[reject]` edge-case-hunter: EmDash drafts past the first page are left out — carried: same as the first-page row.
  - `[low]` `[reject]` edge-case-hunter: `listBlogDrafts` reads files outside its `try`, so one bad file fails the list — carried: same as the unreadable-draft row.
  - `[low]` `[reject]` edge-case-hunter: a heading followed by a single newline, or `####` to `######`, renders as a paragraph with its `#` marks — Real: `headingText` matches only a whole one-line paragraph at levels 1 to 3. The Drafter's blog Markdown puts a blank line after headings and rarely goes below `###`. The fix restructures paragraph rendering.
  - `[low]` `[reject]` edge-case-hunter: REQ-06 restore skips a published idea's session — carried: same as the published-idea-with-a-session row.
  - `[medium]` `[patch]` verification-gap: no test checks that a resumed turn failing for an ordinary reason keeps its SDK session id — Pre-verified gap. Added a `middleware.test.ts` case: turn 2 fails with "API overloaded", `session.json` keeps `sdk-1`, and turn 3 resumes `sdk-1` with the message alone.
  - `[medium]` `[patch]` verification-gap: the page's "didn't go through" handling is never run by a test — Pre-verified gap. Added `admin/StudioPage.test.tsx` for both cases: a refused send restores the text and shows an alert, and a saved failure shows on its turn with the composer left empty. A mutation that drops the guard fails the second case.
  - `[low]` `[reject]` verification-gap (other): `turn()` saves the user turn before reading the garden file, so a later throw leaves an orphan user turn and the page refills the composer — Same root cause as edge-case-hunter's throw-after-the-user-turn row; rejected there.
  - `[false]` `[reject]` intent-alignment: the browser-surface expectations (REQ-02, REQ-04, the REQ-05/06 reload, REQ-07/08 display, REQ-11, REQ-32, the Verify narrative) have no automated test — carried: same as the browser-surface row, since the story sets "Manual, dev server" for them. This pass adds a page-level test anyway (above).
  - `[low]` `[reject]` intent-alignment: REQ-09 memory and INV-8 voice loading are checked only through the options passed to a stub — carried: same as the real-SDK row.
  - `[false]` `[reject]` intent-alignment: INV-5 is tested only at the handler. It compares Origin to the Host header, lets a request without Origin through, and relies on Vite's untested host-check order — INV-5 binds only requests that carry an Origin, and its check method allows a middleware test, which exists (403 on GET and POST). Browsers send Origin on every cross-origin POST and CORS request, and a no-cors GET can't read the JSON. The lens confirmed that Vite 8.4.1 runs its host check first, and the manual check got 403 on the real dev server.
  - `[false]` `[reject]` intent-alignment: INV-1's real `dist/` is checked only by `npm run build`, and the `isDev` registration in `astro.config.mjs` has no test — carried: same as the INV-1 build-gate row.
  - `[false]` `[reject]` intent-alignment: the REQ-03 test locks in published-beats-drafting — carried: same as the published-wins row.
  - `[low]` `[reject]` intent-alignment: a published idea with a session doesn't restore on open — carried: same as the published-idea-with-a-session row.
  - `[false]` `[reject]` intent-alignment: versions show up in story 1, though the intent puts versions in story 2 — Story 2's versions are REQ-23: a recorded, numbered version with a one-line summary. This diff records nothing. Its v1…vn tabs are the prototype's DraftPane, which the story says must stay, showing finished Drafter replies read back from `turns.jsonl`.
  - `[false]` `[reject]` intent-alignment: an invalid `stage` makes the idea, and any session it has, impossible to select — The error row names the bad value, so data that breaks the four-stage model fails loudly. The session files are untouched, and fixing the front matter brings back the idea and its session.
  - `[false]` `[reject]` intent-alignment: changes outside the declared surface (the story 2 ticket note, the build gating deploy, vitest `include`, new dependencies, `disableAllHooks`) — Each is in the plan. The build check is INV-1's test, the note is the sanctioned `tickets.py note`, and `disableAllHooks` keeps the project's bmad-loop hooks from firing in studio agents. None changes a site or admin route.
  - `[low]` `[reject]` intent-alignment: after a dead-session reset the Drafter loses its memory, since earlier turns aren't replayed — Same root cause as blind-hunter's fresh-start row; rejected there.
  - `[low]` `[reject]` intent-alignment: EmDash drafts come from one page — carried: same as the first-page row.

## Design Notes

**Registration (settled 2026-12-16).** EmDash 1.7.1 has no API that lets another integration register a plugin. `emdash()` keeps the `plugins` array it is given, and adding to it from outside would depend on EmDash internals. So the EmDash plugin keeps the `process.argv.includes('dev')` check, and `writingStudioDev()` uses `command === 'dev'`. The build check guards both. Record this in Implementation Notes.

**Module loading.** `integration.mjs` is plain JS and imports nothing at module scope beyond `node:` built-ins, so `astro build` never loads the server code or the SDK. The `.ts` server files use erasable syntax only (no enums, namespaces or parameter properties), `.ts` extensions on relative imports, and `import type` for types, so Node can strip their types.

**Routes** (`/__studio`; the session id is the garden slug, one session per idea):
`GET /garden` → `GardenItem[]`; `GET /drafts` → `DraftFile[]`; `GET /sessions/:slug` → `{ session, turns }` (404 if none); `POST /sessions {slug}` → 201, 404 for an unknown slug or one not matching `^[a-z0-9][a-z0-9-]*$`, 409 if the session exists; `POST /sessions/:slug/turn {text}` → SSE, 404 without a session, 409 while a turn runs, 400 on empty text or bad JSON; `POST /sessions/:slug/stop` → 200.

**Files.** `turns.jsonl` lines: `{"role":"user","text","at"}` when the message arrives, then `{"role":"agent","agentId":"drafter","text","at","stopped"?:true,"error"?:string}` when the reply ends. `session.json`: `{ slug, source: { garden: slug }, agents: { drafter: { sdkSessionId } }, createdAt }`. `current.md` is created empty.

**Agent options.** `cwd: root`, `settingSources: ['project']`, `skills: ['writing-style']`, `model: 'opus'`, `strictMcpConfig: true`, `mcpServers: {}`, `settings: { disableClaudeAiConnectors: true, disableAllHooks: true }`, `tools` and `allowedTools` both `['Read','Grep','Glob','Skill']`, `canUseTool` → deny, `includePartialMessages: true`, `resume` when set. Disabling hooks keeps the project's `bmad-loop relay` hooks from firing for studio agents. The system-prompt append makes the agent the Drafter: load `writing-style` and follow VOICE, LEARNED and SAMPLES, and reply with the full post in Markdown only, with no preamble.

**Prompt.** When `session.json` has no `sdkSessionId`, the prompt is the garden file's full text followed by Adam's message. Otherwise it is the message alone, sent with `resume`. Start drafting calls `startSession`, then `sendTurn` with "Write the first draft."

**Streaming.** Count only `stream_event`s with `parent_tool_use_id === null`. A `content_block_delta` of type `text_delta` → SSE `delta {text}`. A `message_start` clears the buffer and sends `reset {}`, so the text before a tool call never becomes the draft. Take `sdkSessionId` from any message's `session_id`. Each turn ends with exactly one of `done {}`, `stopped {}` or `error {message}`. A `result` with a non-success subtype counts as an error, and so does a thrown non-abort error. An abort is a stop and saves the partial text. Save `sdkSessionId` whatever the outcome. `res.on('close')` while the response is still unfinished aborts like Stop.

**Status.** `deriveStatus`: `published` stays `published` (the prototype's model); otherwise a session folder means `drafting`, else the file's `stage`. Missing or unparseable front matter, or a `stage` outside the four allowed values, gives `{ slug, error }`. Parse with `yaml` between the leading `---` lines (the core schema keeps dates as strings, and empty fields become `null`, which maps to undefined). `seed` is the text of the `## Seed` section; `words` counts the body.

**UI.** Error rows show their error and are disabled. Every other idea offers Start drafting; ideas missing a field also keep the synthetic Shape row, labelled synthetic. Store the selected slug in `localStorage` (`writing-studio:selected`). When the selected idea has status `drafting`, call `getSession` and build the drafting session from its turns. Every Drafter turn that finished with no stop or error becomes a version (v1…vn). Stopped and error turns show in the thread only, marked "stopped" or with the error, and the composer stays usable. Streaming text goes to the DraftPane's `streamingText`; `reset` clears it. Re-fetch the garden list after Start drafting. In a drafting session the Send-to select offers only the Drafter, PanelPicker is hidden, Pin and Create EmDash draft are hidden (story 2), and Send carries "Sends your message and the draft to Anthropic." If the EmDash drafts fetch fails, show the error inside the Drafts tab and keep the `blog-drafts/` rows. The header badge says shaping is synthetic, not drafting.

**Testability.** `createStudioMiddleware` takes `query`, so tests mount it on `http.createServer` and use stubs that yield `stream_event`/`result` messages, throw, or wait on `abortController.signal`.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio scripts` -- expected: all new tests pass.
- `npm run test:run` -- expected: all pass (baseline 86 tests in 10 files).
- `npm run check` -- expected: 0 errors (baseline: 1 error at `astro.config.mjs:42`, which this story fixes).
- `npm run build` -- expected: succeeds, and the check script reports no studio code.

**Manual checks (dev server, `npm run dev` with `.dev.vars` copied from the example):**
- `curl -s localhost:4321/__studio/garden` lists the 5 ideas. `curl -i -H 'Origin: https://evil.example' localhost:4321/__studio/garden` returns 403. `/blog` and `/_emdash/admin` still answer from workerd.
- Live Drafter smoke test, at most 3 Opus turns: start a session on one idea; send a message and Stop it mid-stream; send a second message. Expect `delta` events before the end, a `stopped` turn in `turns.jsonl`, and one unchanged `sdkSessionId` in `session.json`. Delete the test session afterwards.
- In the browser after `/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin`: the Writing Studio page lists real ideas; the Drafts tab shows `blog-drafts/` and EmDash drafts; a reload restores the open session in the one-screen layout.

## Auto Run Result

- Status: built
- Summary: The dev-only Writing Studio runs on real data. A Vite middleware at `/__studio`, registered only under `astro dev`, does the following:
  - lists `digital-garden/` ideas (bad files become error rows) and `blog-drafts/` files;
  - keeps sessions in `.studio/sessions/<slug>/` (`session.json`, `turns.jsonl`, `current.md`);
  - runs one Opus Drafter through the Claude Agent SDK, locked down to read tools, with no MCP servers, connectors or hooks, and with `cwd` at the repo root and project settings. The Drafter streams as server-sent events, stops (including when the client disconnects), resumes its SDK session, recovers from a dead one, and records failures.

  The prototype page is wired to it, keeping its layout. `npm run build` fails if `dist/` contains studio code. This follow-up pass added the two missing tests and fixed a draft-pane flicker at the end of a turn.
- Files changed (story):
  - `package.json`, `package-lock.json` -- SDK 0.3.348 (exact) and `yaml` as devDependencies; `build` runs `scripts/check-no-studio.mjs`
  - `.gitignore` -- ignores `.studio/`
  - `astro.config.mjs` -- adds `writingStudioDev()`; keeps the `process.argv` check for the EmDash plugin, with the reason
  - `plugins/writing-studio/package.json` -- `./dev` export, `@emdash-cms/admin` peer, description
  - `plugins/writing-studio/src/index.mjs` -- `format` cast as const
  - `plugins/writing-studio/src/server/{integration.mjs,middleware.ts,agent.ts,files.ts,types.ts}` -- dev-only integration, `/__studio` routes, Drafter options and streaming, garden/draft/session files, wire types
  - `plugins/writing-studio/src/admin/{api.ts,session.ts,StudioPage.tsx,mock.ts,synthetic.ts,styles.ts}` -- browser client, turns-to-session mapping, the wired page, mock and synthetic drafting removed
  - `scripts/check-no-studio.mjs` -- build-output check for studio code
  - `vitest.config.ts` -- includes `plugins/**` and `scripts/**`
  - Tests: `plugins/writing-studio/src/server/{files,agent,middleware,integration}.test.ts`, `src/server/test-fixtures.ts`, `src/admin/{api,session,StudioPage}.test.ts(x)`, `scripts/check-no-studio.test.mjs`
- Files changed (this follow-up pass):
  - `plugins/writing-studio/src/admin/StudioPage.tsx` -- `draftTurn` clears the streamed text after `loadSession`, not before
  - `plugins/writing-studio/src/admin/StudioPage.test.tsx` -- new: a refused send and a saved Drafter failure, on the page with `./api` mocked
  - `plugins/writing-studio/src/server/middleware.test.ts` -- a resumed turn that fails for an ordinary reason keeps its SDK session id
- Review findings (follow-up pass): 44 findings from 4 lenses (blind-hunter, edge-case-hunter, verification-gap, intent-alignment). Verdicts: high 0, medium 3, low 32, false 8, maybe-false 1.
  - Patched, 3 entries (2 medium, 1 low):
    - A page-level test for the "didn't go through" handling (verification-gap, plus blind-hunter's "StudioPage has no tests").
    - A test that a resumed turn failing for an ordinary reason keeps `sdkSessionId`.
    - The draft-pane flicker when a turn ends.
    - One more row, the disabled error rows, carries a `patch` route from the first pass and needed no change.
  - Deferred, 1: CLAUDE.md still calls the studio a prototype on synthetic data (an agent-context file).
  - Rejected, each with its reason in the Review Triage Log:
    - Low, new:
      - A fresh start after a dead resume doesn't carry the latest version.
      - A throw after the user turn is saved leaves no agent turn.
      - A refused send after an older failed turn drops the text.
      - The composer is page-wide, so a failed send can refill another idea's composer.
      - A failed session load has no Retry.
      - Single-newline and level-4-to-6 headings don't render as headings.
    - Low, carried from the first pass: stuck half-created sessions; published idea with a session; partial `turns.jsonl` line; unscoped read tools (noted on story 2); no turn or budget cap; build-check markers; EmDash drafts pagination; unreadable draft fails the list; the `readSession`/lock race; disconnect before the close listener; Stop before registration; empty replies; "wrote vN" after a failed reload; real SDK only stubbed.
    - False: the HTTPS/HTTP2 Host header (the project has no `server.https`); browser REQs manual-only; INV-5 surface; INV-1 build gate; published-wins test; versions in story 1 (REQ-23 is not built); an invalid `stage` locking the idea; changes outside the declared surface.
    - Maybe-false, carried: a non-success result after an abort.
- Follow-up review recommended: false. This was a follow-up pass, and it patched no high entry (patched: 0 high, 2 medium, 1 low), so the work has converged.
- Verification (follow-up pass):
  - `npx vitest run plugins/writing-studio scripts`: 65 tests in 8 files pass.
  - `npm run test:run`: 151 tests in 18 files pass.
  - `npm run check`: 0 errors, 0 warnings.
  - `npm run build`: succeeds; "check-no-studio: no Writing Studio code in dist/".
  - Mutation check: dropping the `last.error` guard in `draftTurn` fails the new page test.
  - The first pass's dev-server and live Drafter checks are recorded in Implementation Notes. This pass changed only `draftTurn`'s ordering and tests, so it spent no Opus turns.
- Residual risks:
  - The page's Stop button wasn't clicked during a live turn, and the flicker fix wasn't watched in a browser. The page test renders the send path; the ordering change is one line.
  - The read tools can read any path. Story 2 must scope them before the token arrives.
  - The resume recovery depends on the SDK's "No conversation found" text. Both sides of that check are now tested.
  - A future site page containing `writing-studio` in `dist/` would trip the build check, loudly.
  - CLAUDE.md is stale (deferred).

