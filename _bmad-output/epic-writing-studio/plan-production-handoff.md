---
title: 'Writing Studio hand-off can target the production EmDash and recovers a post it already created'
type: feature
ticket: ''
created: '2026-12-18'
status: built
baseline_revision: '4eebab0cf053fbfeef09683c329c3181512ec7b4'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/epic-writing-studio/epic-writing-studio-retrospective.md
  - plugins/writing-studio/src/server/adr-agent-lockdown.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** retrospective action items 1 (R1, R2, R3) and 2; epic INV-2, INV-3, INV-4

**Problem:** "Create EmDash draft" always creates the post in the local dev database, because the hand-off connects to the dev server's own `/_emdash/api/mcp`, and "Open in editor" is a relative link. Any failure after EmDash has created the post (a disconnect, an abort, a failed first-draft write) leaves the idea stuck, since every retry gets `SLUG_CONFLICT`.

**Approach:** An optional `EMDASH_URL` in `.dev.vars` picks the EmDash the hand-off talks to, and is recorded in the hand-off so "Open in editor" points there. Before running the agent, and again after a failed run, the middleware looks the expected slug up itself with one read-only MCP `content_get` call. When the post is this hand-off's draft, it finishes the hand-off from it instead of creating another post.

**Success signal:** with `EMDASH_URL=https://adamslaker.dev` and a production token, the hand-off creates the draft in production and "Open in editor" opens it there; a hand-off aborted after the post was created finishes on retry without `SLUG_CONFLICT`.

## Boundaries & Constraints

**Always:**
- INV-2: `blog-drafts/<slug>.md` stays write-once (`wx`), and a recovered hand-off writes it the same way.
- INV-3: nothing publishes, updates or deletes. The hand-off agent's gate is unchanged. The middleware's own MCP call is hard-coded to `content_get` on `posts`.
- INV-4: the hand-off agent keeps `strictMcpConfig`, no connectors and only the `emdash` server.
- `EMDASH_URL` unset keeps today's behaviour exactly (local MCP, relative editor link).
- `EMDASH_URL` and `EMDASH_TOKEN` are read fresh per hand-off. Their values are never logged or put in an error message, apart from EMDASH_URL's origin.
- A session handed off before this change (no recorded base URL) keeps its relative editor link.

**Never:**
- No live hand-off against production in verification.
- No change to the panel agents, shaping, or the Drafts tab (it keeps listing local EmDash drafts).
- No content_update to repair a mismatched post. A slug held by another post is reported, not overwritten.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| URL-1 | Production target | `EMDASH_URL=https://adamslaker.dev/` | Agent MCP url `https://adamslaker.dev/_emdash/api/mcp`; `handoff.emdashUrl: "https://adamslaker.dev"` | — |
| URL-2 | Unset | no `EMDASH_URL` | MCP url `http://<host>/_emdash/api/mcp`; no `emdashUrl` recorded | — |
| URL-3 | Bad value | `ftp://x`, `https://x/admin`, `not a url` | 412 naming `EMDASH_URL`; query and lookup never called; nothing written | — |
| R1 | Abort after create | Agent emits a `content_create` tool_use, then the run aborts or fails | Lookup finds the draft; first-draft file, lock and garden link written; 200 with `handoff.recovered: true` | — |
| R2 | First-draft write fails after create | `writeFirstDraft` throws once | 500, unlocked; the retry's pre-check finds the post and finishes without running the agent | — |
| R3 | Retry finds the post | Draft with expected slug and title already exists | Agent not run; hand-off finished from it | — |
| SLUG | Slug held by another post | Lookup finds a post whose title differs, or that isn't a draft | 409 naming the slug and that the post isn't this draft; agent not run; nothing written | — |
| LOOKUP | Lookup fails | 401, network error, non-JSON | 502 "Couldn't check EmDash for <slug>: …"; agent not run; nothing written | Post-agent lookup failure keeps the agent's original error |
| NONE | No post yet | Lookup returns NOT_FOUND | Agent runs as today | — |

</frozen-after-approval>

## Code Map

- `plugins/writing-studio/src/server/middleware.ts:376-444` -- `handOff`. MCP url built at `:416`; `runHandOff` → `writeFirstDraft` → `updateSession` (lock) → `linkGardenPost`. `createStudioMiddleware({ root, query })` at `:206`; add an optional `fetch` (default `globalThis.fetch`) for the lookup, so tests stub it.
- `plugins/writing-studio/src/server/handoff.ts` -- `Expected`, `handoffOptions`, `runHandOff`, `postFrom`, `isObject`. Add `emdashBase(value)` (validate, return origin) and `lookupPost({ mcpUrl, token, slug, fetch })`. Fix the comment at `:146-150`: a created post counts only once its tool result arrives; the middleware's lookup covers the rest.
- `plugins/writing-studio/src/server/files.ts:380` `writeFirstDraft`, `:418` `readDevVar` -- reuse both unchanged.
- `plugins/writing-studio/src/server/types.ts:131` `Handoff` -- add `emdashUrl?: string` and `recovered?: true`.
- `plugins/writing-studio/src/admin/StudioPage.tsx:1409-1430` `HandedOffFooter` -- editor href from `handoff.emdashUrl`; line 764 (Drafts tab, local list) unchanged.
- EmDash MCP (`node_modules/emdash/dist/astro/routes/api/mcp.mjs`): stateless Streamable HTTP (`sessionIdGenerator: void 0`), so one `POST` of JSON-RPC `tools/call` works with no `initialize`. Headers: `Authorization: Bearer`, `Content-Type: application/json`, `Accept: application/json, text/event-stream`. The response is JSON or SSE (`data: {...}` lines). `content_get {collection, id: <slug>}` answers `{content:[{type:"text",text}]}` with JSON `{ item: {id, slug, status, data:{title}}, _rev }`; not found is `isError` with `[NOT_FOUND]` in the text.
- `@modelcontextprotocol/sdk` is only a transitive dependency, so the plugin should not import it; use `fetch`.
- Tests: `server/middleware.test.ts` hand-off describe (~727-1036; abort test ~910-927); `server/handoff.test.ts`; `server/test-fixtures.ts` stubs; `admin/StudioPage.test.tsx` handed-off footer.
- Docs: `.dev.vars.example`; `.claude/skills/start-writing/SKILL.md`, `.claude/skills/finish-writing/SKILL.md`; stale "prototype" at `CLAUDE.md:46`, `plugins/writing-studio/package.json:5`, `docs/plans/2026-12-15-writing-studio.md:8,247`, `plugins/writing-studio/src/admin/styles.ts:1`; `plugins/writing-studio/src/server/adr-agent-lockdown.md` (one sentence on the middleware's read-only lookup); `_bmad-output/epic-writing-studio/deferred-work.md` DW-1, DW-3 → `status: done`.

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/src/server/types.ts` -- `Handoff.emdashUrl?`, `Handoff.recovered?`.
- [x] `plugins/writing-studio/src/server/handoff.ts` -- `emdashBase`, `lookupPost` (returns `{ found: false } | { found: true, post }` or throws), comment fix -- URL-3, R1-R3, SLUG, LOOKUP.
- [x] `plugins/writing-studio/src/server/middleware.ts` -- read and validate `EMDASH_URL` with the token check; pre-check lookup; post-failure lookup; one `finish(post, recovered)` path shared by fresh and recovered hand-offs; optional `fetch` -- all rows.
- [x] `plugins/writing-studio/src/admin/StudioPage.tsx` -- editor link from `emdashUrl`; say "Recovered the existing EmDash draft" when `recovered`.
- [x] Tests -- `handoff.test.ts` (`emdashBase` cases, `lookupPost` on JSON, SSE, NOT_FOUND, 401); `middleware.test.ts` (every matrix row; the three named in the intent: abort after a `content_create` tool_use, `writeFirstDraft` throwing after the post exists, a retry recovering via lookup); `StudioPage.test.tsx` (absolute and relative links).
- [x] Docs per the Code Map.

**Acceptance Criteria:**
- WHEN a hand-off finishes with `EMDASH_URL` set, the studio shall show "Open in editor" linking to `<EMDASH_URL origin>/_emdash/admin/content/posts/<postId>`.
- WHEN a hand-off is recovered, the studio shall say so beside the first-draft note.
- The `finish-writing` skill shall put the production editor link in the PR when the hand-off record has `emdashUrl`.

## Design Notes

**Why the middleware looks up, not the agent.** A lookup is one fixed read. Doing it in code is deterministic, costs no model turn, and keeps the agent gate unchanged.

**Flow.** `handOff`: the existing checks, the token, `EMDASH_URL` → `base` (412 if invalid) → take the slot → `lookupPost` (502 on error; 409 SLUG on mismatch; finish if it matches) → run the agent → if `!ok`, `lookupPost` again (errors swallowed; keep the agent's error) → finish or 502. `finish`: `writeFirstDraft` → `updateSession` lock (`emdashUrl: base` when set, `recovered` when it came from a lookup) → `linkGardenPost`.

**Match rule.** A post matches when its `slug` equals the expected slug, its `status` is `"draft"`, and `data.title` equals the expected title. The body is not compared: Portable Text round-trips differ from the Markdown.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio scripts` -- expected: all pass.
- `npm run test:run` -- expected: all pass (baseline 318 in 21 files).
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: "check-no-studio: no Writing Studio code in dist/".

## Review Triage Log

| # | Location | Finding | Verdict | Route | Evidence |
|---|----------|---------|---------|-------|----------|
| 1 | `plugins/writing-studio/src/server/middleware.ts` `handOff` pre-check / `finish` | A re-pin after a failed run whose post the post-failure lookup missed recovers the old post but writes the new pinned text to `blog-drafts/<slug>.md` | low | rejected (behaviour); comment fixed with #2 | Real, but needs the post-failure lookup to miss and a re-pin before retry; the Design Notes match rule deliberately ignores the body, and guarding it would add state. The "file always matches it" comment was corrected. |
| 2 | `plugins/writing-studio/src/server/middleware.ts` `handOff` doc comment | Still says nothing is written when the agent fails and a re-pin hands off the new version | low | patch | The R1 path now finishes from an existing post after a failed run. |
| 3 | `.claude/skills/start-writing/SKILL.md` step 2 | `grep -q '^EMDASH_URL='` disagrees with `readDevVar` (misses `export`/leading whitespace, counts empty as set) | medium | patch | `readDevVar` (`files.ts:418`) accepts `export` and whitespace and treats empty as unset; `export EMDASH_URL=https://adamslaker.dev` would be reported as local while the hand-off goes to production. |
| 4 | `plugins/writing-studio/src/server/middleware.test.ts` R1 abort test | Doesn't assert the garden link on the disconnect path | low | patch | R1 expects the garden link; only the non-abort R1 test asserted it. |
