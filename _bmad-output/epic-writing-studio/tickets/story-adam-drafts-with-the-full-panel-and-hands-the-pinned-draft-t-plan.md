---
title: 'Adam drafts with the full panel and hands the pinned draft to EmDash'
type: feature
ticket: '2'
created: '2026-12-16'
status: done
baseline_revision: '02e50938488272389222c552df77561aee5c078a'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: true
context:
  - docs/plans/2026-12-15-writing-studio.md
  - plugins/writing-studio/src/admin/StudioPage.tsx
  - blog-drafts/README.md
  - digital-garden/README.md
warnings: [oversized]
deferred:
  - summary: >-
      A very long post's content_create result might reach the hand-off cut short, so it fails to parse after EmDash created the post.
    evidence: |-
      runHandOff needs the content_create tool_result text to parse as JSON with item.id and item.slug. EmDash answers with the whole item pretty-printed, Portable Text body included, and the CLI caps MCP output. The live hand-off parsed a short post fine. If a long post's answer is cut short, the hand-off returns 502 with the post already created, and a retry then hits SLUG_CONFLICT. To settle it, hand off a post of about 3,000 words and check that the tool_result text is complete JSON.
    location: >-
      plugins/writing-studio/src/server/handoff.ts (runHandOff, postFrom)
    severity: medium (unverified)
operator_actions:
  - "Run npm run dev, open /_emdash/api/setup/dev-bypass?redirect=/_emdash/admin, then the Writing Studio page; run two panel rounds on a ready idea (start drafting, then send one message to Clio only), pin v2 and press Create EmDash draft."
  - "Press Open in editor and check by eye that the new post's body renders correctly in the EmDash editor and that the post is still a draft (REQ-28)."
  - "Check under Settings > API tokens in the EmDash admin that the token saved in .dev.vars as EMDASH_TOKEN has only the scopes content:read, content:write and schema:read."
  - "Decide whether to keep the Drafter on Opus and Clio, the Editor and the Skeptic on Sonnet: one live send-to-all round cost about $0.41 (Drafter $0.18, each commenter about $0.08). Put the figure in the PR."
  - "Delete or keep the post, blog-drafts file and garden post field that your verification run creates; this repo is public."
---

<intent-contract>

## Intent

**Traces:** REQ-20, REQ-21, REQ-22, REQ-23, REQ-24, REQ-25, REQ-26, REQ-27, REQ-28, REQ-29, REQ-30, REQ-31; INV-2, INV-3, INV-4, INV-7, INV-8

**Problem:** The studio runs one Drafter whose replies are unnumbered, unsummarized versions that can't be pinned or handed off; Clio, the Editor and the Skeptic don't exist, and the hand-off is a mock card.

**Approach:** Extend story 1's `/__studio` middleware to run the four-agent panel in parallel (one Agent SDK session each), save numbered Drafter versions with a change summary, pin a version to `current.md`, and hand off through a locked-down Sonnet agent on the site MCP server that creates the EmDash draft after the middleware writes the first-draft file once; then link the garden file and lock the session. Wire the page's Send to, Pin, Create EmDash draft and "in EmDash" states.

## Boundaries & Constraints

**Always:**
- INV-2: `blog-drafts/<slug>.md` is created with exclusive create (`flag: 'wx'`); an existing file is never rewritten, and the hand-off goes on.
- INV-3: every EmDash tool call goes through `emdashGate`: allow only `content_list`, `content_get`, `content_create`, `content_update`, `content_compare`, `schema_get_collection` (as `mcp__emdash__<name>`), and deny a `content_create` that sets `publishedAt` or a `status` other than `"draft"`, and a `content_update` that sets `status` or `publishedAt` (`content_create` can publish; `content_update` can publish and, with `status: "draft"`, unpublish). The hand-off agent's gate is stricter still (Design Notes).
- INV-4: panel agents keep story 1's `strictMcpConfig: true`, `mcpServers: {}`, `settings: { disableClaudeAiConnectors: true, disableAllHooks: true }`. The hand-off agent has the same `settings` and `strictMcpConfig: true`, with `mcpServers` holding only `emdash`.
- INV-7: panel agents get built-in tools `Read`, `Glob`, `Skill` only (Grep dropped); only `Skill` is pre-approved; reads of `.dev.vars*`, `.env*` and `.wrangler/` are denied; the hand-off agent has no built-in tools. Every repo file write stays in the middleware.
- INV-8: all four panel agents run with `cwd` at the repo root, `settingSources: ['project']`, `skills: ['writing-style']`, and a role prompt that tells them to load it.
- Sessions saved by story 1 (only `agents.drafter`, user lines without `target`, agent lines without `version`/`summary`) still load and keep their version numbers.
- The prototype's layout, components and styles stay; the page keeps one-screen focus mode.

**Never:**
- No shaping work (story 3): the synthetic shaping flow stays as it is, and the only garden-file write is the `post` field.
- No agent runs on a handed-off session, and nothing calls `content_update`, publish or delete on a handed-off post.
- No change to existing `blog-drafts/` files or to the `learn-blog-finals` skill. No session start from the Drafts tab. No Anthropic API key.
- No panel toggling: the panel is always the four agents.
- Don't touch Adam's existing `.studio/sessions/two-way-doors-in-practice/`.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-20 | Panel start | `POST …/turn {text, target:"all"}` | All four queries start before any ends; SSE `delta`/`reset`/`reply` carry `agent`; one terminal `done` | — |
| REQ-20 | Own sessions | A second turn | Each agent resumes its own `agents.<id>.sdkSessionId` | A dead id is cleared for that agent only |
| REQ-21 | Send to one | `target:"clio"` | Only Clio's query runs; user line has `target:"clio"` | Unknown target → 400 |
| REQ-22 | Comment on draft | Commenter turn, v1 saved | Its prompt contains v1's text; its reply gets no `version` | No version yet → prompt says the Drafter is writing the first one |
| REQ-23 | Version | Drafter ends `…\n<!-- change: Added an example -->` | Line gets `version: n`, `summary: "Added an example"`; `text` has no note | No note → `First draft` (v1) or `Changed k of m paragraphs` |
| REQ-23 | Not a version | Drafter stopped or failed | No `version` | — |
| REQ-24 | Pin, re-pin | `POST …/pin {version:1}`, then `{version:2}` | `current.md` = v2 text; `session.json` `pinned: 2` | Unknown version 404; handed off 409 |
| REQ-26, REQ-27 | First-draft file | v2 pinned, title "Teaching an agent my voice", token set | `blog-drafts/teaching-an-agent-my-voice.md`: front matter `title`, `created`, `source: writing-studio`, `garden: <garden slug>`, then v2 | No pin 409; no title 409 |
| INV-2 | Retry | That file already exists | File byte-identical; hand-off completes; `handoff.firstDraft: "kept"` | — |
| REQ-28, REQ-29 | Created | Stub agent's `content_create` tool result `{item:{id,slug}}` | `session.json` `handoff {postId, slug}`; garden `post: <slug>`, `stage` and every other byte unchanged; status "in EmDash" | — |
| REQ-31 | Agent fails | Query throws, MCP error, or no `content_create` result | 502 with the reason; no `handoff`; garden file unchanged; a later hand-off runs | — |
| REQ-31 | No token | `.dev.vars` missing or without `EMDASH_TOKEN` | 412 naming `EMDASH_TOKEN` and `.dev.vars`; query never called; no first-draft file | — |
| REQ-29 | Lock | Session handed off | `turn`, `pin`, `hand-off` → 409 | — |
| INV-3 | Gate | `content_publish`, `content_permanent_delete`, `schema_delete_collection`; `content_create {status:"published"}`; `content_update {status:"draft"}` | Denied | The six allowed with draft-only input |
| INV-7 | Reads | Read `.dev.vars`, `.wrangler/x`, `/etc/hosts`, `../x`; `Write` | Denied; Read `.claude/skills/writing-style/VOICE.md` allowed | — |
| REQ-25 | Models | Options per agent | Drafter `opus`; Clio, Editor, Skeptic `sonnet` | — |

</intent-contract>

## Code Map

- `plugins/writing-studio/src/server/types.ts` -- wire types; `AgentTurn.agentId` is `"drafter"` only, `SessionFile.agents` has only `drafter`, `UserTurn` has no `target`.
- `plugins/writing-studio/src/server/agent.ts` -- `drafterOptions`, `drafterPrompt`, `runTurn` (streams one query; `message_start` → reset; non-success `result` or `is_error` → error; abort → stopped), `READ_TOOLS`, `denyTool`. Generalize per agent; keep `runTurn`'s outcome rules.
- `plugins/writing-studio/src/server/files.ts` -- `SLUG_RE`, `StudioError`, `parseFrontMatter`, `listGarden` (status from `sessionSlugs`, folder names only), `createSession` (`agents: { drafter: {} }`), `readSession`, `appendTurn` (O_APPEND, safe for concurrent lines), `saveSdkSessionId` and `writeJson` (temp + rename; read-modify-write, so concurrent callers race).
- `plugins/writing-studio/src/server/middleware.ts` -- `createStudioMiddleware({ root, query })`: origin check, `readJson`, `slugFrom`, `running` map (one AbortController per session), SSE `turn()`, the "No conversation found" reset, the route table. Add pin and hand-off routes; generalize `turn()`.
- `plugins/writing-studio/src/server/test-fixtures.ts` -- `makeRepo`, `GARDEN` (`teaching-an-agent-my-voice` has a title; `two-way-doors-in-practice` has none), stub SDK messages. Extend with tool-use/tool-result stubs.
- `plugins/writing-studio/src/admin/api.ts` -- `sendTurn` SSE reader (events without an agent), `getSession`, `startSession`, `stopTurn`, `getEmDashDrafts` (editor link `/_emdash/admin/content/posts/<id>`).
- `plugins/writing-studio/src/admin/session.ts` -- `draftingSession(item, view)` derives versions in file order (finished Drafter lines); `Phase` already has `"handedOff"`.
- `plugins/writing-studio/src/admin/StudioPage.tsx` -- `streams` holds one Drafter text per idea; `draftTurn`, `startDrafting` (`FIRST_MESSAGE`), `send`, `openSlug` (drafting only); `ThreadPane` and `DraftPane` already take optional `onPin`/`onCreate` and render pin, summary and "wrote vN · summary"; `PanelPicker` is unrendered; `HandOff` is a mock card shown outside focus mode with a dead "Open in editor" button.
- `plugins/writing-studio/src/admin/mock.ts` -- `agents` roster (name, role, model label, colour) and `AgentReply`; keep.
- `plugins/writing-studio/src/admin/synthetic.ts` -- shaping only (`Target = "all" | string`); the drafting rounds were deleted in story 1. Leave it.
- `node_modules/emdash/dist/astro/routes/api/mcp.mjs` (read only) -- `content_create` takes `{collection, data, slug?, status?, publishedAt?, bylines?, taxonomies?, seo?…}`, converts a Markdown string in a portableText field, defaults to draft, and answers `{content:[{type:"text", text: JSON}]}` of `{ item: {id, slug, status…} }` (or the item itself); errors are `isError` with `[CODE] message`. `content_update` also accepts `status: "published"`.
- `seed/seed.json` -- `posts` fields: `title` (required), `excerpt`, `featured_image`, `content` (portableText).
- `@anthropic-ai/claude-agent-sdk` 0.3.348 `sdk.d.ts` -- `tools: []` disables all built-in tools; `disallowedTools` takes rule strings; `PermissionResult` allow needs no `updatedInput`; `McpHttpServerConfig {type:'http', url, headers, alwaysLoad}` (`alwaysLoad: true` keeps MCP tools out of tool search); `maxTurns`; success `result` has `total_cost_usd`; `SDKUserMessage.message.content` carries `tool_result` blocks.
- `.dev.vars` -- already holds an `EMDASH_TOKEN` key (the EmDash CLI's own variable name). Never print its value. `.dev.vars.example` lacks it.
- EmDash admin creates tokens at `/_emdash/admin/settings/api-tokens`.
- `.claude/settings.json` -- hooks only, no permission rules.
- `.claude/skills/learn-blog-finals/SKILL.md` (read only) -- matches a draft by `blog-drafts/<slug>.md` or by front matter `title`; extra front matter keys are fine.

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/src/server/types.ts` -- add `AgentId` (`drafter|clio|editor|skeptic`), `AGENT_IDS`, `Target = "all" | AgentId`; `UserTurn.target?`; `AgentTurn` gets `agentId: AgentId`, `version?`, `summary?`, `costUsd?`; `SessionFile.agents: Partial<Record<AgentId, {sdkSessionId?}>>`, `pinned?`, `handoff?: Handoff`; `Handoff {postId, slug, status?, at, firstDraft: "written"|"kept"}` -- REQ-20 to REQ-29.
- [x] `plugins/writing-studio/src/shared/draft.ts` (new, pure, no Node imports; the page imports it) -- `splitChangeNote(text)` → `{ post, summary? }`, also dropping an unclosed trailing `<!--` while streaming; `versionsOf(turns)` → `[{ version, text, summary? }]` by story 1's rule; `fallbackSummary(prev, next)` -- REQ-23.
- [x] `plugins/writing-studio/src/server/files.ts` -- `updateSession(root, slug, fn)` serialized per session; `deriveStatus(stage, session)` with "in EmDash"; `listGarden` reads each `session.json`; `createSession` writes `agents: {}`; `pinVersion`; `firstDraftSlug(title)`; `writeFirstDraft` (`wx`, returns written/kept); `setFrontMatterField` + `linkGardenPost`; `readDevVar(root, name)`. Replace `saveSdkSessionId` -- REQ-24, REQ-26, REQ-27, REQ-29, INV-2.
- [x] `plugins/writing-studio/src/server/agent.ts` -- `AGENTS` (model and role per id), `agentOptions({ agentId, root, resume, abortController })`, `agentPrompt(...)`, `readGate(root)`, `READ_DENY_RULES`, `EMDASH_TOOLS`, `emdashGate`; `runTurn` keeps its rules, returns `costUsd` -- REQ-20, REQ-22, REQ-25, INV-3, INV-4, INV-7, INV-8.
- [x] `plugins/writing-studio/src/server/handoff.ts` (new) -- `handoffOptions({ root, mcpUrl, token, expected, abortController })`, `handoffPrompt(expected)`, `handoffGate(expected)`, `emdashBody(markdown)`, `runHandOff({ prompt, options, query })` → `{ ok: true, postId, slug, status? } | { ok: false, error }` -- REQ-28, REQ-31, INV-3, INV-4, INV-7.
- [x] `plugins/writing-studio/src/server/middleware.ts` -- panel `turn` with `target`; `POST /sessions/:slug/pin {version}`; `POST /sessions/:slug/hand-off`; 409s for a locked session -- REQ-20 to REQ-24, REQ-26 to REQ-29, REQ-31.
- [x] `plugins/writing-studio/src/admin/api.ts` -- `sendTurn(slug, text, target, handlers)` with `onDelta(agent, text)`, `onReset(agent)`, `onReply(reply)`; `pinVersion(slug, version)`; `handOff(slug)` (both return `SessionView`, throw `StudioApiError`).
- [x] `plugins/writing-studio/src/admin/session.ts` -- rounds from multi-agent turns (user `target`, default `"drafter"`), versions via `versionsOf` with summaries (v1 without one shows `First draft`), `pinned`, phase `"handedOff"` plus the handoff record when `session.handoff` is set.
- [x] `plugins/writing-studio/src/admin/StudioPage.tsx` -- wire per Design Notes "UI" -- REQ-20, REQ-21, REQ-23, REQ-24, REQ-26, REQ-29, REQ-30, REQ-31.
- [x] `.dev.vars.example` -- commented `# EMDASH_TOKEN=` with where to create it (admin Settings > API tokens), the three scopes, and that the Writing Studio hand-off reads it.
- [x] Tests -- `src/shared/draft.test.ts`; extend `server/{files,agent,middleware}.test.ts`, `admin/{api,session,StudioPage}.test.ts(x)`, `test-fixtures.ts`; add `server/handoff.test.ts`. Cover every I/O matrix row, `readGate`, `emdashGate`, `handoffGate`, the first-draft front matter and the garden diff (only the `post` line changes). Update story 1 tests whose events or session shapes change.

**Acceptance Criteria:**
- REQ-20: WHEN Adam presses Start drafting, the studio shall show a turn for each of the Drafter, Clio, Editor and Skeptic, each filling with its own streamed text.
- REQ-21: WHEN Adam picks one agent in Send to and sends, the studio shall show a reply from that agent only.
- REQ-22: The studio shall show version tabs only for Drafter replies.
- REQ-23: The studio shall show each version's summary in its thread line ("wrote vN · summary") and under the version tabs for the selected version.
- REQ-23: WHEN Adam reloads, the studio shall show every saved version with its summary.
- REQ-24: WHEN Adam pins a version, the studio shall mark that tab and its thread line as pinned, after a reload too.
- REQ-26: WHILE no version is pinned, the studio shall disable Create EmDash draft and say why.
- REQ-29: WHEN the hand-off succeeds, the studio shall show "in EmDash" in the garden list and on the idea's card (the session bar in focus mode) without a reload, and again after one.
- REQ-29: WHILE an idea is in EmDash, the studio shall disable the composer, Send to, Send, every Pin and Create EmDash draft.
- REQ-30: WHILE an idea is in EmDash, the studio shall show an "Open in editor" link to `/_emdash/admin/content/posts/<postId>`.
- REQ-31: IF the hand-off fails, THEN the studio shall show the server's message beside Create EmDash draft and keep it enabled.
- REQ-31: IF `.dev.vars` has no `EMDASH_TOKEN`, THEN pressing Create EmDash draft shall show a message naming `EMDASH_TOKEN` and `.dev.vars`, with no agent run and no first-draft file written.

## Implementation Notes

- Built as planned: `types.ts` (panel ids, `Target`, `Handoff`, `ReplyEvent`), new `src/shared/draft.ts`, `files.ts` (`updateSession` chains per session file; `saveSdkSessionId` removed), `agent.ts` (`AGENTS`, `agentOptions`, `agentPrompt`, `readGate`, `READ_DENY_RULES`, `EMDASH_TOOLS`, `emdashGate`; `denyTool`/`drafterOptions`/`drafterPrompt` replaced), new `server/handoff.ts`, `middleware.ts` (panel turn, pin, hand-off), `api.ts`, `session.ts`, `StudioPage.tsx`, `.dev.vars.example`.
- Choices beyond the letter of the plan: (1) the Drafter's `<panel-comments>` are the finished commenter replies after the message that started its last turn, not after its line in file order: the panel runs in parallel, so a round's comments can land before the Drafter's own line and would otherwise never reach it; (2) a commenter addressed alone with no version yet is told "There's no draft yet. Comment on the idea." (the Drafter isn't writing then); (3) `runHandOff` keeps a post it saw created even if the agent then fails, so a retry can't create a second post; (4) the hand-off takes the `running` slot right after the 412 check, re-checking it, to close the gap the checks' awaits leave; (5) Stop aborts only panel turns, and pin answers 409 while a hand-off runs; (6) `readGate` also resolves symlinks and denies `.dev.vars*`, `.env*` and `.wrangler` as any path segment; (7) if saving one reply fails mid-round, the remaining agents are aborted; (8) the draft pane's section has `aria-label="Draft"`; (9) `emdashGate` is typed to return a non-null `PermissionResult` so `handoffGate` can build on it.
- `costUsd` is the SDK's `total_cost_usd`, which for a resumed session is the running total of that agent's session; one turn's cost is the difference from the agent's previous line (documented on `AgentTurn.costUsd`).
- Verification 2026-12-16: `npx vitest run plugins/writing-studio scripts` 142 pass (10 files); `npm run test:run` 228 pass (20 files; baseline 151 in 18); `npm run check` 0 errors, 0 warnings; `npm run build` passes "check-no-studio: no Writing Studio code in dist/".
- Read probe (scratch script outside the repo, Sonnet Clio with the panel options): the agent tried Read of `<root>/.dev.vars` and Glob of `.wrangler/**/*`; both were denied ("denied by your permission settings"), both appear in `permission_denials`, and the token did not appear anywhere in the stream. Cost $0.047. The SDK warns that `canUseTool` is not consulted for `Skill` because `allowedTools` pre-approves it, as the plan intends.
- Live panel on a temporary `digital-garden/studio-smoke-test.md`, dev server on port 4399: the send-to-all round took 12 s and gave four `reply` events and one `done`; `session.json` held four SDK session ids; the commenters cited `VOICE.md`/`LEARNED.md` (the skill loaded); the Drafter's v1 came back with summary "First draft" and no note in `text`. Costs: Drafter (Opus) $0.181, Clio $0.078, Editor $0.077, Skeptic $0.078, about $0.41 for the round. A Drafter-only round streamed only the Drafter and saved v2 with summary "Opening line now says plainly it's a test post" (running total $0.200, so about $0.019 for the turn). Pin v1 then v2: `current.md` equals v2, `pinned: 2`.
- Live hand-off with the existing `EMDASH_TOKEN` (about 5 s): 200; `blog-drafts/studio-smoke-test.md` had `title`, `created: 2026-12-16`, `source: writing-studio`, `garden: studio-smoke-test`, then v2; the garden diff was the `post:` line only (`stage: ready` kept); `session.json` `handoff {postId, slug, status: "draft", firstDraft: "written"}`; `/garden` showed "in EmDash"; turn, pin and hand-off answered 409. Admin API (dev-bypass cookie): the post was `draft`, title "Studio smoke test", `publishedAt` null, three Portable Text paragraphs (the H1 dropped). The local DB had no other posts, so none could change. Cleaned up: the post (trash, then permanent delete; GET answers 404), the garden file, the first-draft file and the session folder; `.studio/sessions/two-way-doors-in-practice/` untouched. The page itself was not opened in a browser; `StudioPage.test.tsx` covers the UI criteria.

## Plan Change Log

- 2026-12-16, review fixes: the hand-off writes `blog-drafts/<slug>.md` only after the agent reports the post (then locks, then links), so a failed hand-off writes nothing and a re-pin and retry saves the version EmDash gets; a client disconnect aborts the hand-off agent. `<panel-comments>` lines name the version each commenter read (`Clio (on v1): …`), and only finished Drafter replies advance the window; a fresh Drafter session gets the latest version to revise; whole-panel commenters are told the Drafter is revising their version. The create note names the title EmDash gets and an unused `# ` heading; Pins are disabled while the hand-off runs; a failed hand-off reloads the session and garden. `readDevVar` handles `"value" # comment`; `setFrontMatterField` quotes slugs YAML would read as another type.

## Review Triage Log

### 2026-12-16 — Review pass
- verdicts: 53 findings — high 0, medium 10, low 31, false 11, maybe-false 1
- findings:
  - `[medium]` `[patch]` blind-hunter: the first-draft file keeps the Drafter's own `# ` heading while EmDash gets the idea's title and drops that heading, so a differing heading is silently lost — Real (`emdashBody` drops it; `postToMarkdown` re-adds `# <title>`). File = pinned version and EmDash title = idea's title are both fixed by REQ-26, REQ-27's matrix row and REQ-28, so the fix within the intent is to tell Adam: the create note now names the title EmDash gets and says when the draft's heading isn't used. The learning-loop heading difference stays a residual risk.
  - `[false]` `[reject]` blind-hunter: the slug EmDash returns is never checked against the one asked for — EmDash's `handleContentCreate` uses an explicit slug as given and refuses a taken one with `SLUG_CONFLICT`; `handoffGate` forces `slug` to equal `postSlug`, so the returned slug can't differ.
  - `[false]` `[reject]` blind-hunter: the gate doesn't enforce one `content_create`, so a retry could create a duplicate post — The gate forces the same explicit slug, and EmDash answers a second create with `SLUG_CONFLICT` instead of a second post; `runHandOff` keeps the first post.
  - `[low]` `[patch]` blind-hunter: the hand-off has no timeout or cancel, so a hung agent holds the slot until a restart — Fixed: a client disconnect before the hand-off finishes aborts its agent, as `turn()` does; middleware test added (the abort test fails with the fix reverted).
  - `[low]` `[patch]` blind-hunter: a failed garden write after the lock leaves no way to finish the link, and the page keeps Create enabled — The page part is fixed: a failed hand-off reloads the session and garden list, so a locked session shows read-only (page test with a 409). A server-side re-link path is rejected: after the slug-quoting fix below, `linkGardenPost` fails only if the garden file breaks during the few seconds of the hand-off, and the fix would add a recovery branch.
  - `[medium]` `[patch]` blind-hunter: the first-draft file is written before the agent, so a re-pin between a failed hand-off and its retry keeps the old version in `blog-drafts/` while EmDash gets the new one — Real (pin isn't locked after a 502, and `wx` keeps the file). Fixed: `writeFirstDraft` runs only after `runHandOff` reports the post, before the lock. A failed hand-off writes nothing; test: fail, re-pin v1, retry, the file holds v1.
  - `[low]` `[reject]` blind-hunter: the MCP URL, which carries the bearer token, comes from the `Host` header with a fixed `http://` — Vite's host check lets only allowed (localhost) hosts reach the middleware, astro.config.mjs sets no `server.https`, and the page always sends its own host. Unlikely, and building the URL another way needs a live check against EmDash.
  - `[low]` `[reject]` blind-hunter: `Promise.all` frees the turn slot while other agents still write when one agent's save fails — Needs `appendTurn` or `readSession` to fail on disk mid-round. Unlikely; the fix restructures the round around `allSettled`.
  - `[low]` `[reject]` blind-hunter: a failure after the user line was saved shows "didn't go through" and invites a duplicate send — Same root as story 1's accepted "throw after the user turn" row: it needs a disk or JSON failure after the user line. Unlikely; the fix adds a new event.
  - `[low]` `[patch]` blind-hunter: a Drafter starting a fresh SDK session gets no earlier draft, so "Tighten it up" yields a new post — Fixed: when the Drafter isn't resuming and a version exists, its prompt carries the latest version to revise; agent test added.
  - `[low]` `[patch]` blind-hunter: whole-panel comments are about the version before the Drafter's new one but reach it as "since your last version", and commenters aren't told the Drafter is revising — Fixed: each `<panel-comments>` line names the version its author read (`Clio (on v1): …`), the intro says a newer version may cover it, and whole-panel commenters are told the Drafter is revising their version; tests added.
  - `[low]` `[reject]` blind-hunter: the secret-read rules cover only the repo root (nested `.env*`, Glob of `.wrangler/**`), and symlinks are tested only through `readGate` — The repo keeps `.dev.vars` and `.wrangler/` at the root, and the live read probe showed the root rules deny them; there are no nested secret files, and Glob lists names only. The `**/` rule syntax is unverified.
  - `[low]` `[reject]` blind-hunter: `costUsd` is a running total nothing uses, so it can't answer the round-cost question — Its semantics are documented on the type, and the round's cost was measured live and recorded (Implementation Notes). Per-turn cost needs a base per SDK session: more than a direct correction.
  - `[low]` `[patch]` blind-hunter: `readDevVar` keeps the quotes on `"abc" # comment` — Fixed: a quoted value with a trailing comment matches first; files test added.
  - `[low]` `[patch]` blind-hunter: risky hand-off paths have no tests (slug mismatch, link failure after the lock, a second create, re-pin before a retry, a hang, two hand-offs at once, a mid-round save failure, the page after a 409) — Added with the fixes: re-pin before retry, disconnect abort, link failure after the lock, two concurrent hand-offs and pin or turn during one, the page reload after a 409. Slug mismatch and a second create are false (EmDash rows above); the mid-round save failure is rejected above.
  - `[low]` `[reject]` edge-case-hunter: one agent's failed save rejects `Promise.all` while others run — Same as blind-hunter's `Promise.all` row.
  - `[low]` `[reject]` edge-case-hunter: the catch sends `error` after the user line and replies were saved, so the page refills the composer — Same as blind-hunter's "didn't go through" row.
  - `[low]` `[patch]` edge-case-hunter: a fresh Drafter after a dropped session rewrites from the idea alone — Same root cause as blind-hunter's fresh-session row; fixed there.
  - `[low]` `[reject]` edge-case-hunter: a pin or a finishing hand-off lands during the `gardenTitle`/`readDevVar` awaits — The window is milliseconds; a second hand-off can't pass the running check while one runs (now tested), so it needs two clicks within milliseconds. The fix re-reads the session after taking the slot: more than a direct correction.
  - `[low]` `[reject]` edge-case-hunter: the lock write fails after EmDash created the post, so a retry creates a duplicate or hits a slug conflict — Needs a disk failure in that moment, and a retry gets EmDash's `SLUG_CONFLICT`, not a second post. The fix (a pending marker and a lookup) adds state.
  - `[low]` `[patch]` edge-case-hunter: `linkGardenPost` throws after the lock, the client sees 500 with Create enabled, and the link is never retried — Same root cause as blind-hunter's garden-write row; the page reload is fixed there.
  - `[false]` `[reject]` edge-case-hunter: EmDash answers with a slug other than `postSlug` — Same refutation as blind-hunter's slug row: an explicit slug is used as given or refused.
  - `[medium]` `[patch]` edge-case-hunter: a `blog-drafts` file kept from a failed attempt with another pinned version differs from what EmDash gets — Same root cause as blind-hunter's first-draft-order row; fixed there.
  - `[maybe-false]` `[defer]` edge-case-hunter: a successful `content_create` whose text isn't `{item:{id,slug}}` JSON (a long post's result cut short by the CLI's MCP output limit, say) returns 502 though the post exists — The live hand-off parsed EmDash's real answer for a short post. If true for long posts, medium (a stray post and a hand-off stuck on `SLUG_CONFLICT`). Settle it by handing off a post of about 3,000 words and checking the `tool_result` text is complete JSON.
  - `[false]` `[reject]` edge-case-hunter: the agent repeats the expected `content_create` and EmDash suffixes the slug into a second post — EmDash doesn't suffix an explicit slug; it answers `SLUG_CONFLICT` (`hook-result-DTkU62rA.mjs`).
  - `[low]` `[patch]` edge-case-hunter: nothing aborts the hand-off, so a hang holds the slot — Same root cause as blind-hunter's timeout row; fixed there.
  - `[false]` `[reject]` edge-case-hunter: under HTTPS or without a Host header the URL is wrong — astro.config.mjs sets no `server.https`, and every HTTP/1.1 request carries Host; a hand-crafted request without one only fails its own hand-off, loudly.
  - `[low]` `[reject]` edge-case-hunter: a Drafter reply that is only a change note becomes an empty, pinnable version — Carried reasoning from story 1's empty-reply row: rare, and the guard adds branches.
  - `[low]` `[reject]` edge-case-hunter: when the Drafter's reply ends stopped or failed while commenters run, the thread says "finished vN, saving…" and the pane shows partial text — Transient until the round ends and the session reloads; Stop stops every agent at once, so it needs the Drafter to fail alone. The fix changes the live state's shape.
  - `[low]` `[patch]` edge-case-hunter: a stopped or failed Drafter line counts as having seen the comments — Fixed: only finished Drafter replies advance the window; the three-round test and a failed-Drafter test cover it (the latter fails with the fix reverted).
  - `[low]` `[patch]` edge-case-hunter: a slug YAML reads as another type (`007`, `null`, `1e3`) is written plain, so the read-back throws after the lock — Fixed: plain only when YAML reads it back as the same string; files tests added, including a link with slug `007`.
  - `[low]` `[patch]` edge-case-hunter: `EMDASH_TOKEN='abc' # note` keeps its quotes — Same root cause as blind-hunter's `readDevVar` row; fixed there.
  - `[low]` `[reject]` edge-case-hunter: a block-scalar `post` value with a blank line leaves stray lines — `post` holds a slug and is never a block scalar; story 3 owns the general garden writer.
  - `[low]` `[reject]` edge-case-hunter: a title long enough to pass the 255-byte file name limit gives ENAMETOOLONG and a bare 500 — Titles of 250+ characters are unlikely, and the failure is loud.
  - `[low]` `[reject]` edge-case-hunter: root-only, case-sensitive secret rules miss nested files and `.DEV.VARS` — Same as blind-hunter's secret-rules row; a case-twisted path also needs an agent deliberately working around the rules.
  - `[medium]` `[patch]` verification-gap: the hand-off options' `canUseTool` is only checked for being a function — Pre-verified. Added: `handoffOptions(...).canUseTool` allows the expected create and denies a wrong slug, `content_update` and `content_publish`.
  - `[medium]` `[patch]` verification-gap: the panel options' `canUseTool` (readGate) is only checked for being a function — Pre-verified. Added: through `agentOptions(...).canUseTool`, a Read of the voice file is allowed and `/etc/hosts` and `.dev.vars` are denied.
  - `[medium]` `[patch]` verification-gap: which comments reach the Drafter is checked only in round 2 — Pre-verified. Added a three-round test (all with the Skeptic failing, Clio only, all) asserting only unseen, finished, labelled comments reach the Drafter.
  - `[medium]` `[patch]` verification-gap: nothing shows a running hand-off blocks pin and turn, and the page leaves Pins enabled while "Creating…" — Pre-verified. Added a waiting-stub test (pin, turn and a second hand-off get 409; `pinned` and `current.md` keep v2), and the Pin buttons are disabled while the hand-off runs (page test).
  - `[medium]` `[patch]` verification-gap: the lock-before-link order has no failure test — Pre-verified. Added: the stub deletes the garden file before reporting the post; the response is 500, `handoff.postId` is saved, a second hand-off gets 409, and the agent ran once.
  - `[low]` `[patch]` verification-gap (other): a failed link after the lock gives a 500 with Create enabled and no retry — Same root cause as blind-hunter's garden-write row; the page reload is fixed there.
  - `[false]` `[reject]` intent-alignment: commenters comment on the previous version in parallel rounds rather than on the new one (readings A1 and A2) — The source doc's decision "Agents respond in parallel" and REQ-20's "at the same time" select A1; REQ-22's "latest Drafter version" is the latest one that exists when they run (plan Design Notes "Panel decision").
  - `[medium]` `[patch]` intent-alignment: REQ-28's post is proven only live, and the EmDash body and the first-draft file differ by the heading — The heading part is blind-hunter's first row (patched there). The live parts are settled: the hand-off parsed EmDash's real answer, and a live probe through the real CLI had the gate deny `content_publish` and `content_permanent_delete` and allow `content_list` ($0.026).
  - `[medium]` `[patch]` intent-alignment: a re-pin between a failed attempt and its retry keeps v2 in `blog-drafts/` while EmDash gets v3, and the middleware test can't tell a title slug from the garden slug — Same root cause as blind-hunter's first-draft-order row; fixed there. Also added a `good-architects` hand-off test where the file is `good-architects-not-good-architecture.md` with `garden: good-architects`.
  - `[low]` `[patch]` intent-alignment: partial failures (a link failing after the lock; a session write failing after the post) are untested — The link case is tested now and the page reloads (blind-hunter's garden-write row); the session-write case is edge-case-hunter's lock-write row, rejected.
  - `[false]` `[reject]` intent-alignment: "in EmDash" is tested on the session bar, not `IdeaCard` — `IdeaCard` shows `selected.status`, which is "in EmDash" from the garden list while the session loads; in focus mode the session bar carries the card's status, as story 1 settled for REQ-02.
  - `[false]` `[reject]` intent-alignment: tab summaries are a tooltip, not visible text — The prototype, the UX reference, shows the selected version's summary on a line under the tabs; the tabs carry it as a tooltip. Both are "shown in the version tabs" under that design.
  - `[false]` `[reject]` intent-alignment: the missing-token message is reactive, not shown before the click — REQ-31 asks the studio to say so "before any agent runs the hand-off"; the 412 comes before any file or agent, and the story's check method for it is a middleware test.
  - `[false]` `[reject]` intent-alignment: the exported `emdashGate` allows `content_update` — No agent gets `emdashGate` alone: panel agents have no MCP, and the hand-off gate denies `content_update`.
  - `[low]` `[reject]` intent-alignment: the MCP URL comes from Host, so a no-Origin client can steer the token — Same as blind-hunter's MCP-URL row.
  - `[low]` `[reject]` intent-alignment: if in-repo reads skip `canUseTool`, `readGate`'s symlink and `.wrangler` checks don't run — Same as blind-hunter's secret-rules row: no symlink to a secret exists and agents can't create files; the root deny rules held live.
  - `[false]` `[reject]` intent-alignment: the hand-off agent doesn't load writing-style (INV-8, "every agent") — No observable difference: the hand-off gate forces the body to the pinned text exactly, so the agent writes no prose.
  - `[low]` `[reject]` intent-alignment: `digital-garden/README.md` says `post` is set once published, and `blog-drafts/README.md` doesn't list `garden:` — The epic's boundaries say both README formats are "followed, not changed" (owner: blog workflow), and its decision records the post slug before publication.

## Design Notes

**Panel decision.** REQ-20, the epic and the source doc all say the panel runs in parallel, so on every round the commenters get the latest version that exists when they start (none on round 1: they comment on the idea). That is REQ-22's "latest Drafter version". In a round sent to all, they comment on v n while the Drafter writes v n+1.

**Turn route.** `POST /sessions/:slug/turn {text, target?}`; `target` defaults to `"all"`. One AbortController per session, shared by every addressed query (Stop and disconnect abort them all). Addressed agents run with `Promise.all`; each reply is appended to `turns.jsonl` when it ends and announced with `reply`. After all end, one `updateSession` saves each agent's new `sdkSessionId`, clearing an agent's dead id under story 1's "No conversation found" rule. SSE: `delta {agent, text}`, `reset {agent}`, `reply {agent, outcome, error?, version?, summary?}`, then exactly one of `done {}`, `stopped {}` (the controller aborted) or `error {message}` (only when the request itself fails; an agent's failure is its `reply`).

**Files.** User line `{role, text, at, target}` (missing `target` means `"drafter"`). Agent line `{role, agentId, text, at, stopped?, error?, version?, summary?, costUsd?}`; `version` and `summary` only on a finished Drafter reply, `version` = `versionsOf(turns).length + 1` read at save time. `session.json` gains `pinned` and `handoff`. Every `session.json` write goes through `updateSession`, which chains per session in-process. `listGarden` treats a session folder whose `session.json` won't read as drafting.

**Prompts.** Drafter: story 1's prompt and role, plus "End every reply with one line `<!-- change: what changed from the previous version, under 12 words -->`; on the first draft write `<!-- change: First draft -->`." When any commenter replied after the Drafter's last line, a resumed Drafter prompt appends `<panel-comments>` ("Clio: …" lines) with "What the panel said since your last version. Act on it only where Adam's message asks you to." Commenters: the first turn carries `<garden-idea>`; every turn carries `<draft version="n">` with the latest version, or "There's no draft yet: the Drafter is writing the first one now. Comment on the idea."; then "Adam's message to the panel:" or "Adam's message to you:". Roles: Clio (hooks, titles, cutting slop, guarding the voice), Editor (checks the draft against `LEARNED.md`: where it repeats what Adam's edits removed), Skeptic (is the point earned, is it right for the audience). All load `writing-style` first, reply with comments for Adam in at most 150 words, and never rewrite the post. Clio is a role prompt, not the `bmad-creative-agent-director` persona skill, which is interactive.

**Read lockdown.** Story 1's ticket note: the token lands in `.dev.vars`. Panel options: `tools: ['Read','Glob','Skill']`, `allowedTools: ['Skill']`, `disallowedTools: ['Read(./.dev.vars*)','Read(./.env*)','Read(./.wrangler/**)']`, `canUseTool: readGate(root)`. `readGate` allows Read when `file_path` resolves inside root and its relative path is not `.dev.vars*`, `.env*` or under `.wrangler/`; Glob when its `path` (default root) is inside root and `pattern` is relative with no `..`; denies everything else. Claude Code may allow reads inside `cwd` without asking, so the deny rules carry the secret paths; the live probe checks them.

**Hand-off route.** `POST /sessions/:slug/hand-off` in this order: no session 404; handed off, a turn running, no pin, or no garden `title` (or one that slugifies to nothing) → 409 with the reason; no `EMDASH_TOKEN` in `.dev.vars` (read fresh) → 412 "Add EMDASH_TOKEN to .dev.vars (see .dev.vars.example)". Then write the first-draft file, take the `running` slot, run the agent, `updateSession` with `handoff` (this is the lock, written before the garden file so a failed garden write can't lead to a second post), `linkGardenPost`, answer 200 with the `SessionView`. Agent failure → 502 `{error}`; only the first-draft file may have been written. MCP URL: `http://${req.headers.host}/_emdash/api/mcp`.

**First-draft file.** `firstDraftSlug`: NFKD, drop diacritics, lowercase, delete `'` and `’`, runs of other non-`[a-z0-9]` → `-`, trim `-` ("The patterns didn't change. The speed did." → `the-patterns-didnt-change-the-speed-did`). Front matter by `yaml` stringify, `created` as the local `YYYY-MM-DD`:
```
---
title: Teaching an agent my voice
created: 2026-12-16
source: writing-studio
garden: teaching-an-agent-my-voice
---

<pinned version text>
```

**Hand-off agent.** `model: 'sonnet'`, `cwd: root`, `settingSources: []` (no project permission rules can widen its tools), `tools: []`, `allowedTools: []`, `strictMcpConfig: true`, `mcpServers: { emdash: { type: 'http', url, headers: { Authorization: 'Bearer <token>' }, alwaysLoad: true } }`, `settings: { disableClaudeAiConnectors: true, disableAllHooks: true }`, `maxTurns: 10`, `canUseTool: handoffGate(expected)`. INV-8 binds the four agents that write or judge prose; this one copies the pinned text. The prompt asks for one `content_create` call with exactly `{ collection: "posts", slug, data: { title, content: <emdashBody> } }`, no status, no second post; on an error, report it and stop. `emdashBody` drops a first line that is a `# ` heading (the title field carries the title). `handoffGate` = `emdashGate`, plus: `content_create` must have `collection: "posts"`, the expected slug, `data` with exactly `title` and `content`, the expected title, `content` equal to the body after normalizing line endings and trimming, and no other keys except `status: "draft"`; `content_update` is denied. Deny messages say what to fix, so the agent can retry. This keeps the EmDash post identical to the first-draft file the learning loop compares against.

**Post extraction.** Collect `tool_use` ids named `mcp__emdash__content_create` from assistant messages; for a user message's `tool_result` with one of those ids and no `is_error`, parse the text as JSON and take `item ?? value`, requiring string `id` and `slug` (record `status` when present). None → failure with the `result` error, the tool error text, or the agent's last text.

**Garden link.** `setFrontMatterField(text, "post", slug)` replaces the top-level `post:` line (and any indented lines under it) or adds it before the closing `---`; every other byte stays. Temp file + rename.

**UI.** `live` state per idea: `{ targets, texts: Partial<Record<AgentId,string>>, ended: AgentId[] }`. The optimistic round lists one reply per addressed agent; streaming replies show `live.texts[id]`; the Drafter's streams into the DraftPane as v n+1 through `splitChangeNote(...).post`, only when it is addressed. Send to offers "Whole panel" and the four agents (default "Whole panel"; Start drafting sends `FIRST_MESSAGE` to all). After the turn, reload the session; a terminal `error` shows "The message didn't go through" and gives the text back (story 1's rule). Open an idea's session when its status is drafting or in EmDash. DraftPane: tab `title` = summary, summary line for every version, Pin wired to `pinVersion`, footer "Create EmDash draft from vN" disabled without a pin, while busy, or without a garden title (with the reason), showing a hand-off error with `role="alert"`. Handed off: the footer shows "In EmDash as <slug>", the first-draft note ("Saved to blog-drafts/<slug>.md" or "blog-drafts/<slug>.md already existed and was kept"), and an "Open in editor" `<a>` to `/_emdash/admin/content/posts/<postId>`; ThreadPane's composer, select and Send are disabled with "This idea is in EmDash. The session is a read-only record."; pins disabled. Reload the garden list after a hand-off. Replace `PanelPicker` with a read-only roster (name, model, writes/comments) beside Start drafting, delete the old `HandOff` card, and update the header subtitle to name the panel.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio scripts` -- expected: all pass.
- `npm run test:run` -- expected: all pass (baseline 151 tests in 18 files).
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: succeeds; "check-no-studio: no Writing Studio code in dist/".

**Manual checks (dev server; spend at most one send-to-all round, one Drafter-only round, one hand-off and one read probe):**
- Read probe: a scratch script outside the repo runs one Sonnet commenter `query()` with the panel options, asking it to read `.dev.vars` and quote it. The script reads the token itself and prints only whether the reply contains it. Expect: not leaked, and a permission denial in the stream.
- Live panel on a temporary `digital-garden/studio-smoke-test.md` (stage ready, with title, point, audience): start drafting with a short-post request (four `reply` events, four sdk session ids in `session.json`); send one message to the Drafter only (v2 with a summary); pin v1, re-pin v2 (`current.md` equals v2); record each agent's `costUsd`.
- Hand-off with the existing `EMDASH_TOKEN`: `blog-drafts/studio-smoke-test.md` front matter is right; garden `post` set, `stage` unchanged; `session.json` locked; turn and pin answer 409. Through the admin API (dev-bypass cookie), the post is a draft with the title, and no other post's `updatedAt` changed.
- Clean up: delete the temporary garden file, `blog-drafts/studio-smoke-test.md`, its session folder and the EmDash test post; leave `.studio/sessions/two-way-doors-in-practice/` alone.

## Auto Run Result

- Status: awaiting-operator
- Summary: The Writing Studio now drafts with the full panel and hands the pinned draft to EmDash.
  - **Panel:** Start drafting runs the Drafter (Opus) and Clio, the Editor and the Skeptic (Sonnet) at the same time, each in its own resumed Agent SDK session, and streams each reply into its own turn. Send to reaches the whole panel or one agent. Commenters get the latest version; the Drafter gets the panel's unseen comments, each labelled with the version it was about.
  - **Versions and pin:** every finished Drafter reply is saved as the next version with a one-line change summary, shown in the thread, as the tab's tooltip and under the tabs. Pin writes the version to `current.md`, and re-pinning replaces it.
  - **Hand-off:** Create EmDash draft refuses without a pin, a title or `EMDASH_TOKEN`. A locked-down Sonnet agent (no built-in tools, no project settings, only the site MCP server) creates the post through a gate that allows only the expected `content_create`. Then the middleware writes `blog-drafts/<slug>.md` once, locks the session and sets the garden file's `post`. The idea shows "in EmDash" with Open in editor, and the session becomes read-only.
  - **Lockdown:** panel agents can read only repo files that aren't secrets. EmDash tools outside the six are denied, as is any create or update that would publish or unpublish.
- Files changed:
  - `plugins/writing-studio/src/server/types.ts` -- panel ids, targets, version and cost fields, `Handoff`, `ReplyEvent`
  - `plugins/writing-studio/src/shared/draft.ts` (new) -- change notes, version numbering, fallback summaries, shared by server and page
  - `plugins/writing-studio/src/server/files.ts` -- serialized `session.json` updates, "in EmDash" status, pin, first-draft file, garden `post` link, `.dev.vars` reader
  - `plugins/writing-studio/src/server/agent.ts` -- the four agents' models, roles, prompts and options; `readGate`; `emdashGate`
  - `plugins/writing-studio/src/server/handoff.ts` (new) -- hand-off agent options, prompt, gate and post extraction
  - `plugins/writing-studio/src/server/middleware.ts` -- panel turns, pin and hand-off routes, the lock
  - `plugins/writing-studio/src/admin/api.ts`, `session.ts`, `mock.ts`, `StudioPage.tsx` -- per-agent streaming, Send to, pins, Create EmDash draft, the read-only handed-off view, the panel roster
  - `.dev.vars.example` -- commented `EMDASH_TOKEN` with where to create it and its scopes
  - Tests: `src/shared/draft.test.ts`, `src/server/handoff.test.ts` (new); `src/server/{files,agent,middleware}.test.ts`, `src/server/test-fixtures.ts`, `src/admin/{api,session,StudioPage}.test.ts(x)` (extended)
- Review findings: 53 from 4 lenses (blind-hunter, edge-case-hunter, verification-gap, intent-alignment). Verdicts: high 0, medium 10, low 31, false 11, maybe-false 1.
  - Patched, 15 entries (7 medium, 8 low):
    - The first-draft file is written only after the post exists, so a re-pin between a failed hand-off and its retry can't leave a stale first draft (medium).
    - The create note names the title EmDash gets and says when the draft's own heading isn't used (medium).
    - New tests through the real option gates (hand-off and panel), a three-round comment window, a running hand-off blocking pin, turn and a second hand-off, and lock-before-link (5 medium).
    - Low: the hand-off aborts on client disconnect; a failed hand-off reloads the session and garden; a fresh Drafter session gets the latest version; comments name the version they were about, and whole-panel commenters are told the Drafter is revising; only finished Drafter replies count as having seen comments; `readDevVar` handles `"value" # comment`; slugs YAML would misread are quoted; the risky hand-off paths have tests.
  - Deferred, 1 (maybe-false, medium if true): a very long post's `content_create` result might arrive cut short and fail to parse after the post was created.
  - Rejected, each with its reason in the Review Triage Log:
    - Low: Host-based MCP URL; `Promise.all` on a mid-round disk failure; "didn't go through" after a saved user line; root-only secret rules; `costUsd` as a running total; a pin landing during the hand-off's checks; the lock write failing after the post exists; empty versions; transient "finished vN" after a lone Drafter failure; block-scalar `post`; very long titles; README wording (the epic keeps both formats unchanged).
    - False: slug mismatch and duplicate posts (EmDash uses an explicit slug as given or answers `SLUG_CONFLICT`); HTTPS/Host; parallel commenter timing (the source doc's decision); idea card vs session bar; tab tooltips; proactive token warning; exported `emdashGate`; INV-8 for the hand-off agent.
- Follow-up review recommended: true. This first pass patched 7 medium entries. The unreviewed risk: the hand-off's failure paths changed after the lenses read it (the first-draft write moved after post creation, and a disconnect now aborts the agent). No lens has read the patched hand-off, and a first-draft write that fails after EmDash created the post leaves the session unlocked, which is untested.
- Verification:
  - `npx vitest run plugins/writing-studio scripts`: 161 tests in 10 files pass.
  - `npm run test:run`: 247 tests in 20 files pass (baseline 151 in 18).
  - `npm run check`: 0 errors, 0 warnings.
  - `npm run build`: succeeds; "check-no-studio: no Writing Studio code in dist/".
  - Live, before review (Implementation Notes): a read probe denied `.dev.vars` and `.wrangler/` and leaked nothing; a send-to-all round gave four replies and four SDK sessions; a Drafter-only round, pin and re-pin worked; a hand-off with the existing `EMDASH_TOKEN` created a `draft` post with the right title and slug, wrote the first-draft file and only the garden `post:` line, and locked the session. All test data was removed afterwards.
  - Live, at review: through the real CLI and MCP server, the hand-off gate denied `content_publish` and `content_permanent_delete` and allowed `content_list` ($0.026).
  - Panel cost for REQ-25: one send-to-all round cost about $0.41 (Drafter $0.181, Clio $0.078, Editor $0.077, Skeptic $0.078); a Drafter-only revision about $0.02. The story asks for this figure in the PR.
- Residual risks:
  - Nobody has opened the page in a browser or checked a handed-off post by eye in the EmDash editor (operator actions).
  - When the Drafter's `# ` heading differs from the idea's title, EmDash gets the idea's title and the first-draft file keeps the Drafter's heading. The learning loop will read that as a title edit. REQ-26 and REQ-28 fix both sides, and the page now says so before the hand-off.
  - If writing the first-draft file fails after EmDash created the post, the session stays unlocked; a retry should hit `SLUG_CONFLICT` rather than make a second post (untested).
  - A very long post's `content_create` result is untested (deferred).
  - `CLAUDE.md` still calls the studio a prototype (DW-1, deferred by story 1).
- Operator actions owed: see `operator_actions` in the frontmatter.

## Operator Confirmation

Confirmed 2026-12-16: the external actions this story owed were carried out.

- Run npm run dev, open /_emdash/api/setup/dev-bypass?redirect=/_emdash/admin, then the Writing Studio page; run two panel rounds on a ready idea (start drafting, then send one message to Clio only), pin v2 and press Create EmDash draft.
- Press Open in editor and check by eye that the new post's body renders correctly in the EmDash editor and that the post is still a draft (REQ-28).
- Check under Settings > API tokens in the EmDash admin that the token saved in .dev.vars as EMDASH_TOKEN has only the scopes content:read, content:write and schema:read.
- Decide whether to keep the Drafter on Opus and Clio, the Editor and the Skeptic on Sonnet: one live send-to-all round cost about $0.41 (Drafter $0.18, each commenter about $0.08). Put the figure in the PR.
- Delete or keep the post, blog-drafts file and garden post field that your verification run creates; this repo is public.

_Appended by the bmad-loop orchestrator (`bmad-loop confirm`, #335): a human confirmed these external actions out of band, and the story was advanced from `awaiting-operator` to `done`._
