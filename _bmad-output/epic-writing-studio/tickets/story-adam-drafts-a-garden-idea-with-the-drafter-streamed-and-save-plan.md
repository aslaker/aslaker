---
title: 'Adam drafts a garden idea with the Drafter, streamed and saved'
type: feature
ticket: '1'
created: '2026-12-16'
status: draft
baseline_revision: 'e37ff152457a49d47289b75def559f21d31420c1'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - docs/plans/2026-12-15-writing-studio.md
  - plugins/writing-studio/src/admin/StudioPage.tsx
  - plugins/writing-studio/src/admin/mock.ts
  - plugins/writing-studio/src/admin/synthetic.ts
  - plugins/writing-studio/src/index.mjs
  - astro.config.mjs
  - .claude/skills/creating-plugins/references/admin-ui.md
  - digital-garden/README.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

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

</frozen-after-approval>

## Code Map

- `astro.config.mjs` -- registers `writingStudioPlugin()` via `process.argv.includes('dev')`; add the dev integration here.
- `plugins/writing-studio/src/index.mjs` -- plugin descriptor; `package.json` exports `.` and `./admin`.
- `plugins/writing-studio/src/admin/StudioPage.tsx` -- reuse `SessionBar`, `DraftPane`, `ThreadPane`, `IdeaCard`, `StatusBadge`, `StartRow` (already carries the REQ-11 notice). Replace `stream`/fake-streaming state, `startDrafting`, `send` (drafting branch), `stop`, and `statusOf`. Drafts tab rows at lines ~401-434 use `drafts` from `mock.ts` with a `href="#"` editor link.
- `plugins/writing-studio/src/admin/mock.ts` -- types `GardenItem`, `DraftItem`, `Agent`, `AgentReply` and the `agents` list are still used; delete `garden` and `drafts` arrays, keep `shapingProposals`/`titleOptions` for synthetic shaping.
- `@emdash-cms/admin` (installed via emdash 1.7.1) -- `fetchContentList('posts', { status: 'draft' })` returns `{ items: ContentItem[] }` with the admin session; editor URL `/_emdash/admin/content/posts/<id>`.
- `@anthropic-ai/claude-agent-sdk` 0.3.348 (spike version, not yet installed) -- `query({ prompt, options })`; options used: `abortController`, `resume`, `cwd`, `settingSources`, `strictMcpConfig`, `settings`, `mcpServers`, `tools`, `allowedTools`, `canUseTool`, `skills`, `model`, `includePartialMessages`, `systemPrompt`. Text deltas come as `stream_event` messages; `result` ends the turn; every message carries `session_id`.
- `vitest.config.ts` -- `include` covers only `src/**`; extend to `plugins/**`.
- `.github/workflows/pr-validation.yml` -- runs `npm run test:run` and `npm run build`.

## Tasks & Acceptance

**Execution:**
- [ ] `package.json`, `.gitignore` -- add `@anthropic-ai/claude-agent-sdk@0.3.348` and `yaml` as devDependencies; `build` becomes `astro build && node scripts/check-no-studio.mjs`; ignore `.studio/`.
- [ ] `plugins/writing-studio/src/server/files.ts` -- `listGarden(root)`, `listBlogDrafts(root)`, `deriveStatus(stage, hasSession)`, session file helpers (`createSession`, `readSession`, `appendTurn`, `saveSdkSessionId`). Fresh read per request.
- [ ] `plugins/writing-studio/src/server/agent.ts` -- `drafterOptions({ root, resume, abortController })` (the INV-4/7/8 options, Opus, Drafter system-prompt append: reply with the full post in Markdown only, using `writing-style`) and `runTurn({ prompt, options, query, onDelta })` returning `{ text, sdkSessionId }`.
- [ ] `plugins/writing-studio/src/server/middleware.ts` -- `createStudioMiddleware({ root, query })`: origin check, the routes in Design Notes, one `AbortController` per running session, SSE responses.
- [ ] `plugins/writing-studio/src/server/integration.ts` + `package.json` export `./dev` -- `writingStudioDev()` integration: in `astro:config:setup`, only when `command === 'dev'`, add a Vite plugin (`enforce: 'pre'`, `configureServer`) mounting the middleware; dynamic-import the SDK inside it.
- [ ] `astro.config.mjs` -- add `writingStudioDev()`; try registering the EmDash plugin from the integration's `command` first; if EmDash won't take it, keep the `process.argv` check. Record which in Implementation Notes and with `tickets.py note`.
- [ ] `plugins/writing-studio/src/admin/api.ts` -- browser client: `getGarden`, `getDrafts`, `getSession`, `startSession`, `sendTurn` (SSE reader over `fetch`), `stopTurn`.
- [ ] `plugins/writing-studio/src/admin/StudioPage.tsx` -- load lists from the API (and EmDash drafts via `fetchContentList`); status from the server's `status`; error row for bad files; Start drafting available on every idea; drafting session uses the Drafter only, shows streamed text, Stop, stopped/error turns, restores from `getSession`; Drafter turns map to versions in `DraftPane`; hide Pin and Create EmDash draft; Send shows the Anthropic notice; drop the "synthetic agents" badge for drafting.
- [ ] `plugins/writing-studio/package.json` -- add `@emdash-cms/admin` peer; drop "Mock data only" from the description.
- [ ] `scripts/check-no-studio.mjs` -- scan `dist/` for `writing-studio`, `__studio`, `emdash-writing-studio`; exit 1 naming the file on a hit.
- [ ] `vitest.config.ts` + `plugins/writing-studio/src/server/*.test.ts` -- node-env tests for every I/O matrix row and for `drafterOptions`.

**Acceptance Criteria:**
- REQ-02: The studio shall render one `StatusBadge` value per idea, from the server's `status`, in both the list and the idea card.
- REQ-04: WHEN Adam opens the Drafts tab, the studio shall list `blog-drafts/` files (title, date) and EmDash drafts linking to `/_emdash/admin/content/posts/<id>`, with no session action.
- REQ-06: WHEN Adam reloads with a session open, the studio shall show every earlier turn.
- REQ-11: The studio shall show "Sends … to Anthropic" beside Start drafting and Send.
- REQ-32: WHILE a session is open, the session bar, document pane and conversation pane shall fit one screen.
- INV-1: WHEN `npm run build` runs, the check script shall find no studio code in `dist/`.

## Implementation Notes

## Plan Change Log

## Review Triage Log

## Design Notes

**Routes** (session id is the garden slug; one session per idea):
`GET /garden`, `GET /drafts`, `GET /sessions/:slug` (404 if none), `POST /sessions {slug}`, `POST /sessions/:slug/turn {text}` (SSE), `POST /sessions/:slug/stop`. A second turn while one runs gets 409.

**Turn line** in `turns.jsonl`: `{"role":"user","text":…,"at":…}` then `{"role":"agent","agentId":"drafter","text":…,"at":…,"stopped"?:true,"error"?:string}`. `session.json`: `{ slug, source: { garden: slug }, agents: { drafter: { sdkSessionId } }, createdAt }`.

**SSE events:** `delta {text}`, `done {}`, `stopped {}`, `error {message}`.

**Origin:** allow no `Origin`, or one equal to `http://${req.headers.host}`; else 403.

**Front matter:** parse with `yaml` between leading `---` lines; seed is the `## Seed` section's text; `words` counts the body. Parse failure → `{ slug, error }`.

**Testability:** the middleware takes `query` as a parameter, so tests pass a stub that yields fake `stream_event`/`result` messages, throws, or waits on the abort signal.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio` -- expected: all server tests pass
- `npm run test:run` -- expected: pass
- `npm run check` -- expected: no errors
- `npm run build` -- expected: succeeds, check script reports no studio code

**Manual checks:**
- Under `npm run dev`: garden lists real files; Drafts tab shows `blog-drafts/` and EmDash drafts; start a session, send, watch the stream, Stop mid-reply, reload and see turns restored; a second message keeps context and `session.json` keeps one SDK session id.
- `curl -i -H 'Origin: https://evil.example' localhost:4321/__studio/garden` returns 403; `/blog` and `/_emdash/admin` still respond.
