---
title: 'Writing Studio targets production by default, with an explicit local flag and a visible target label'
type: feature
ticket: ''
created: '2026-12-26'
status: built
baseline_revision: '1c5bb865defc74a94762de8a4b041f182f91f00c'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/epic-writing-studio/epic-writing-studio.md
  - _bmad-output/epic-writing-studio/plan-production-handoff.md
  - plugins/writing-studio/src/server/adr-agent-lockdown.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** epic INV-1, INV-3, INV-4, INV-5, INV-9; REQ-04 (Drafts tab)

**Problem:** The studio's EmDash target is local unless `EMDASH_URL` is set, the Drafts tab always lists the local EmDash, and nothing on the page says which EmDash the studio talks to. Adam works against production; the local database is only for testing large or structural changes.

**Approach:** Production is the default target: `EMDASH_URL` + `EMDASH_TOKEN` from `.dev.vars`. `npm run dev:local` (an explicit flag) points the studio at the dev server's own EmDash with `EMDASH_LOCAL_TOKEN`. One target decides the hand-off, the Drafts tab and the editor links, and the studio always shows it. This is part A of a split; part B (open, edit and save existing posts) is in `_bmad-output/deferred-work.md`.

**Success signal:** With production vars set, `npm run dev` shows "EmDash: production (adamslaker.dev)", lists production drafts with editor links on adamslaker.dev, and a hand-off creates the draft there; `npm run dev:local` shows "EmDash: local" and uses only the local EmDash.

## Boundaries & Constraints

**Always:**
- INV-1: no studio code in the build (`check-no-studio` stays green).
- INV-3: nothing publishes, updates or deletes. The hand-off agent's gate is unchanged. The middleware's own EmDash calls are read-only (the existing `content_get` lookup and a draft list).
- INV-4, INV-5, INV-9 unchanged.
- Tokens are read fresh from `.dev.vars` per request and never sent to the browser, logged or put in an error message; only the target's kind and origin are shown.
- Sessions handed off before this change keep their recorded links.

**Never:**
- No copying or syncing production content into the local database.
- No live call to production in verification; tests fake EmDash, manual checks use `npm run dev:local`.
- No change to `npm run dev:prod`, `scripts/dev-prod.mjs` or `src/lib/dev-target.ts` (PR #86).
- No opening, editing or saving of existing posts (part B).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| T-1 | Production default | `npm run dev`, `EMDASH_URL=https://adamslaker.dev`, `EMDASH_TOKEN` set | Target `{kind: production, origin: https://adamslaker.dev}`; hand-off MCP at that origin; `handoff.emdashUrl` recorded | — |
| T-2 | Production, URL unset | `npm run dev`, no `EMDASH_URL` | Label "EmDash: not set up"; hand-off and Drafts tab refuse | 412 naming `EMDASH_URL` and `npm run dev:local` |
| T-3 | Production, token missing | URL set, no `EMDASH_TOKEN` | Hand-off and Drafts tab refuse | 412 naming `EMDASH_TOKEN` |
| T-4 | Local flag | `npm run dev:local`, `EMDASH_LOCAL_TOKEN` set, `EMDASH_URL` set too | Target `{kind: local, origin: http://<dev host>}`; `EMDASH_URL` and `EMDASH_TOKEN` ignored; relative editor links; no `emdashUrl` recorded | — |
| T-5 | Local, token missing | `npm run dev:local`, no `EMDASH_LOCAL_TOKEN` | Hand-off and Drafts tab refuse | 412 naming `EMDASH_LOCAL_TOKEN` |
| T-6 | Bad URL | `EMDASH_URL=https://x/admin` | Refuses as today | 412 `BAD_URL` |
| T-7 | Drafts tab, production | T-1 config | Lists the target's draft posts; each links to `<origin>/_emdash/admin/content/posts/<id>` | EmDash error → the tab shows "Couldn't load drafts from <origin>: …" (no token); the rest of the page works |
| T-8 | Bad flag value | Target env var set to anything but `local` | Treated as misconfigured | 412 naming the variable and allowed value |

</frozen-after-approval>

## Code Map

- `plugins/writing-studio/src/server/middleware.ts` -- `handOff` reads `EMDASH_TOKEN` at `:490`, `EMDASH_URL` at `:492`, falls back to `http://${host}` at `:495`, records `emdashUrl` at `:525`; route table `:707-750`; `createStudioMiddleware` takes injectable `fetch`/`run` at `:230-242`. Replace the inline reads with one target resolver; add `GET /__studio/target` and `GET /__studio/emdash-drafts`.
- `plugins/writing-studio/src/server/handoff.ts` -- reuse `emdashBase()` `:214-224` and `mcpUrlOf()` `:227`; `lookupPost` `:278-343` unchanged.
- `plugins/writing-studio/src/server/files.ts:418-437` -- `readDevVar`, reuse unchanged.
- New `plugins/writing-studio/src/server/target.ts` -- pure `resolveTarget({ mode, vars, host })` → `{ kind, origin, token } | { error }`.
- `plugins/writing-studio/src/admin/api.ts:104-114` -- `getEmDashDrafts()` uses the browser's `fetchContentList` (always local); switch to `GET /__studio/emdash-drafts`. Add `getTarget()`.
- `plugins/writing-studio/src/admin/StudioPage.tsx` -- Drafts tab load `:292-300`, render `:709`, `:799-845` (badge "EmDash" `:824`, link `:838-841`); hand-off footer link `:1621`. Add a target label in the page header.
- `plugins/writing-studio/src/server/pr.ts:54,71` -- already uses `emdashUrl`; unchanged.
- `package.json` -- add `dev:local`.
- Tests: `server/test-fixtures.ts` `fakeEmdash` `:150-191` (MCP only; extend for the REST list); `middleware.test.ts` `setup()` `:150-170`, `.dev.vars` via `vars` `:757-764`, `EMDASH_URL` suite `:1370`; `admin/StudioPage.test.tsx` mocks `fetchContentList` (replace).
- Docs: `.dev.vars.example` (production default, `EMDASH_LOCAL_TOKEN`); `CLAUDE.md` (commands, Writing Studio line); `.claude/skills/start-writing/SKILL.md` step 2 (unset `EMDASH_URL` now means "not set up", not local); `plugins/writing-studio/src/server/adr-agent-lockdown.md` (the read-only draft list); `docs/plans/2026-12-15-writing-studio.md` where it says `EMDASH_URL` unset is local.

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/src/server/target.ts` + `target.test.ts` -- resolver and its cases -- T-1..T-6, T-8.
- [x] `plugins/writing-studio/src/server/middleware.ts` -- hand-off uses the resolver; `GET /target` (kind, origin, or the setup problem; never a token); `GET /emdash-drafts` (read-only REST list of `posts` with `status=draft` at the target with the bearer token) -- T-1..T-8.
- [x] `plugins/writing-studio/src/admin/api.ts`, `StudioPage.tsx` -- target label always visible (production styled as a warning); Drafts tab from `/emdash-drafts`; links absolute for production -- T-2, T-7.
- [x] `package.json` -- `"dev:local"` sets the target env var to `local` and runs `astro dev`.
- [x] Tests -- `target.test.ts`, `middleware.test.ts` (every matrix row; token absent from every response body), `StudioPage.test.tsx` (label per kind, Drafts links).
- [x] Docs per the Code Map.

**Acceptance Criteria:**
- WHILE the Studio page is open, the studio shall show which EmDash it targets, or that none is set up.
- WHEN `npm run dev:local` runs, the studio shall make no request to the `EMDASH_URL` origin.
- The hand-off shall keep every behavior of the production hand-off plan, apart from where the target comes from.

## Design Notes

**One resolver.** The target env var (`WRITING_STUDIO_TARGET=local`, set only by `dev:local`) is read from `process.env` once per request with `.dev.vars` read fresh. `local` → `{ kind: "local", origin: "http://" + host, token: EMDASH_LOCAL_TOKEN }`; unset → `{ kind: "production", origin: emdashBase(EMDASH_URL), token: EMDASH_TOKEN }`; anything else is T-8.

**Drafts list over REST, not MCP.** `GET <origin>/_emdash/api/content/posts?status=draft` with `Authorization: Bearer` returns `{ data: { items } }`; it's a plain read like the existing lookup and needs only `content:read`. Map to `{ id, slug, title, updatedAt, href }` on the server so the browser never needs the token.

## Verification

**Commands:**
- `npx vitest run plugins/writing-studio` -- expected: all pass.
- `npm run test:run` -- expected: all pass.
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: "check-no-studio: no Writing Studio code in dist/".

**Manual checks (dev):**
- `npm run dev:local` with a local `EMDASH_LOCAL_TOKEN`: label "EmDash: local", Drafts tab lists local drafts, a hand-off creates a local draft.
- `npm run dev` with `EMDASH_URL` removed: label "EmDash: not set up" and the 412 text names `npm run dev:local`. Don't run it against production.

## Review Triage Log

Pass 1 (quick): 4 findings: 0 high, 0 medium, 4 low, 0 false, 0 maybe-false.

| # | Lens | Location | Finding | Verdict | Route | Evidence |
|---|------|----------|---------|---------|-------|----------|
| 1 | quick | `plugins/writing-studio/src/admin/StudioPage.tsx` mount effect | Target label and problem banner are read once and go stale after a `.dev.vars` edit | low | patch | `getTarget()` runs only in the mount effect, while the server reads `.dev.vars` per request. The mode env var is fixed for the process, so the label can never claim "local" while the studio is on production; only setup state goes stale. Fix: refetch on focus or visibility |
| 2 | quick | `plugins/writing-studio/src/server/target.ts` `resolveTarget` | Empty `WRITING_STUDIO_TARGET` resolves to production, contrary to T-8 | low | patch | `mode !== undefined && mode !== ""` treats `""` as unset; T-8 says anything but `local` is misconfigured. The implementer deviated from a clear plan; the fix is trivial |
| 3 | quick | `plugins/writing-studio/src/server/emdash-drafts.ts` | Drafts list reads one page (EmDash's default limit of 50) | low | reject | The old `fetchContentList` call had the same limit; 50+ open drafts is unlikely on this blog; paging needs a cursor loop |
| 4 | quick | `plugins/writing-studio/src/server/emdash-drafts.ts` filter | An item with no `status` is kept, so a published post could be listed as a draft | low | patch | The filter keeps items whose `status` isn't a string. Direct correction: keep only `status === "draft"` |
