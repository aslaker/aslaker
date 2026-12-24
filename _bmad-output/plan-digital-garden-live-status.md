---
title: 'Digital garden page with live "thinking about" status'
type: feature
ticket: ''
created: '2026-12-21'
revised: '2026-12-21'
status: built
baseline_revision: 'b49d226a1486abc137cb83423c5960d784378e17'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - digital-garden/README.md
  - seed/seed.json
  - src/live.config.ts
  - src/pages/blog/index.astro
  - src/pages/llms.txt.ts
  - src/components/BlogListPage.tsx
  - src/components/sections/hero/Hero.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The digital garden lives only in the repo, so visitors can't see the ideas Adam is growing or what he is thinking about right now. Adam wants his thought process visible: "actively thinking" when an agent is working on a seed with him, fading to "last thinking about" afterwards, and any agent (not just Claude Duet) able to report it.

**Approach:** Status lives in EmDash, not in new infrastructure. A hidden EmDash collection `garden_status` holds one entry per seed (entry slug = seed slug) with two datetime fields, `last_thought_at` and `active_until`. Agents report status through what EmDash already exposes in production: the REST content API with a personal access token, or the built-in MCP server's `content_update` tool. The site reads the collection with `getEmDashCollection('garden_status')` and merges it with the seed files in the repo, which stay the source of seed titles and text. A new `/garden` page shows every seed as a plant whose growth follows its `stage`, with live "thinking now" or "last thought about" status. The home page gets a one-line "Adam's actively thinking about…" / "Adam was last thinking about… 2 hours ago" link, and the blog page gets a small "Growing in the garden" strip linking to `/garden`. Look follows the Claude Design canvas "Digital garden page design".

**Success signal:** With an EmDash token, one REST `PUT` (or one MCP `content_update`) setting a seed's `active_until` 15 minutes ahead makes the home line and that seed's plant show "thinking now" within a minute, and once `active_until` passes both read "last thinking about … ago".

## Boundaries & Constraints

**Always:**
- Writes go only through EmDash's own auth (personal access token or OAuth, limited by scope and role). The site adds no write endpoint, no new secret and no token-checking code.
- Seed titles and text shown on the site come from the repo files, never from `garden_status`. Only the two datetime fields are read from EmDash.
- `garden_status` entries whose slug is not a listed seed are ignored. A seed with no entry still shows, with its `tended` date as "last thought about".
- "Active" fades on its own when `active_until` passes (a time comparison on read; no cleanup job). "Last thought about" never expires.
- All motion stops under `prefers-reduced-motion`; content shows without JavaScript (status line is an enhancement).
- Ships as a GitHub **draft** PR. No merge, no deploy, no production token created and no production content written by the agent.

**Never:**
- No new Cloudflare resources or bindings (no KV, Durable Objects, Worker Loader, websockets or cron) and no new Worker secret.
- No EmDash plugin for this (production runs none; revisit only if pinging through `content_update` proves clumsy).
- Don't move seed content into EmDash; `digital-garden/` and the `blog-router` flow stay as they are.
- Don't reuse the Writing Studio's `plugins/writing-studio/src/server/files.ts` (Node-only, dev-only, INV-1 of that epic).
- Don't wire pings into other workflows or skills; only document the ping and ship a helper script.
- Don't change seed files' content, beyond an opt-out flag on the studio smoke test.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| S-1 | Ping active | `PUT` entry `agent-hoarding` with `last_thought_at` = now, `active_until` = now+15 min | Entry live immediately (no separate publish); seed shown active | EmDash returns 401/403/409 itself |
| S-2 | Ping done | `PUT` with `active_until` = now (or null), `last_thought_at` = now | Seed shown "last thinking about … just now" | Same |
| S-3 | No or bad token | write without valid bearer | EmDash 401; nothing changes | Handled by EmDash |
| S-4 | Unknown slug | `garden_status` entry `not-a-seed` exists | Ignored by every page and the status route | No error expected |
| S-5 | Seed with no entry | new seed in repo, no `garden_status` entry | Shown with `lastThoughtAt` = `tended`, not active | No error expected |
| S-6 | Read status | `GET /api/garden/status` | Listed seeds with `slug`, `title`, `stage`, `active`, `lastThoughtAt`; active first, then most recent | Short public cache; EmDash read error → seeds with fallback dates, not a 500 |
| S-7 | Expired active | `active_until` 1 min ago, `last_thought_at` 16 min ago | `active: false`, "last thinking about … 16 minutes ago" | No error expected |
| S-8 | Bad field value | `active_until` missing or not a date | Treated as not active; `last_thought_at` missing falls back to `tended` | No error expected |

</frozen-after-approval>

## Code Map

- `seed/seed.json` -- EmDash schema; add the `garden_status` collection next to `posts`. Seeds don't migrate on deploy, so Adam applies it once in the admin (or via the setup/seed command) per environment.
- `src/live.config.ts` -- the single `_emdash` live collection; `getEmDashCollection('garden_status')` works through it with no change.
- `src/pages/llms.txt.ts` -- pattern for an `APIRoute` that reads EmDash on the Worker.
- `src/pages/blog/index.astro` + `src/components/BlogListPage.tsx` -- blog page; add the strip above `BlogList`. Shows the `cacheHint` pattern.
- `src/components/sections/hero/Hero.tsx` -- home hero (prerendered, `client:load`); add the status line at the top of the hero content. Prerendered, so status is fetched in the browser.
- `src/components/pages/ContentPageView.tsx`, `src/components/shell/AppShell` -- page chrome to reuse for `/garden`.
- `wrangler.jsonc` -- unchanged. `run_worker_first` lists only top-level prerendered pages; garden pages are server-rendered.
- `digital-garden/*.md` -- seeds; front matter `stage`, `planted`, `tended`, `title`; text under `## Seed`. `README.md`, `_template.md`, `_guiding-idea.md` are not seeds. `studio-smoke-test.md` is a test file.
- `src/styles/global.css` (Motion section) -- add garden keyframes there with the reduced-motion off switch.

## Tasks & Acceptance

**Execution:**
- [x] **Spike first (dev):** (done 2026-12-21, both checks passed; see Spike results) add `garden_status` to `seed/seed.json` with `supports: []` (no drafts, no revisions), `hidden: true`, `routable: false`, `titleField: "seed"`, fields `seed` (string), `last_thought_at` (datetime), `active_until` (datetime). Apply in local admin, create and publish one entry, then `PUT` a field change with a dev personal access token. Confirm (a) the change is live without a publish call and (b) `getEmDashCollection('garden_status')` from an anonymous request returns it with the entry slug. If either fails, stop and report before building on it.
- [x] `src/lib/garden.ts` -- load seeds with `import.meta.glob('/digital-garden/*.md', { eager: true })`; skip `_*`, `README`, and `listed: false`; title = front matter `title` or the slug in words; `seed` = first paragraph under `## Seed`. One source for pages and the status route.
- [x] `src/lib/garden-status.ts` -- pure logic: map `garden_status` entries to `{ slug, lastThoughtAt, activeUntil }`, drop unknown slugs and bad dates, merge with seeds into the status shape (S-4..S-8), sort, relative-time text.
- [x] `src/lib/garden-status.test.ts`, `src/lib/garden.test.ts` -- unit-test S-1..S-8 at the merge level and seed loading.
- [x] `src/pages/api/garden/status.ts` -- read-only `GET`: `getEmDashCollection('garden_status')` + seeds → JSON, `Cache-Control: public, max-age=30`. No `POST`.
- [x] `src/components/garden/useGardenStatus.ts` -- fetch on mount, poll every 60 s, pause when the tab is hidden.
- [x] `src/components/garden/ThinkingLine.tsx` -- the home line (active / last / hidden when nothing).
- [x] `src/components/garden/GardenPage.tsx`, `Plant.tsx` -- garden layout from the design: beds by stage, SVG plant per stage, active plant sways and glows.
- [x] `src/pages/garden/index.astro`, `src/pages/garden/[slug].astro` -- server-rendered with status read in the page (works without JS) and the hook for live updates; seed page renders the Markdown, links to other seeds rewritten to `/garden/<slug>`, other relative links to GitHub; unknown slug 404s.
- [x] `src/components/garden/GardenStrip.tsx` + `BlogListPage.tsx` -- strip at the top of the blog.
- [x] `src/components/sections/hero/Hero.tsx` -- mount `ThinkingLine`.
- [x] `scripts/garden-ping.mjs` -- `node scripts/garden-ping.mjs <slug> [--done]`; reads `EMDASH_URL` and `EMDASH_TOKEN`, gets the entry's id and `_rev`, `PUT`s the two fields. Agent-agnostic helper; not wired into anything.
- [x] `scripts/garden-sync.mjs` -- creates and publishes a `garden_status` entry for each listed seed that lacks one (dry run by default, `--apply` to write). Adam runs it against production; the agent only runs it against local dev.
- [x] `digital-garden/studio-smoke-test.md` -- add `listed: false`; `digital-garden/README.md` -- the folder is now shown at `/garden`; document `listed`, the `garden_status` collection, the ping (REST, MCP `content_update`, helper script) and the sync step for new seeds.
- [x] `CLAUDE.md` -- document the garden files, the `garden_status` collection and the two scripts.

**Acceptance Criteria:**
- WHEN a visitor opens `/garden`, the page shall list every listed seed grouped by stage with its title, seed sentence and status.
- WHEN a visitor opens `/garden/<slug>`, the page shall show that seed's full notes and its status; an unknown slug shall 404.
- WHEN the blog page loads, it shall show a strip linking to `/garden` with the seed count.
- WHILE a seed's `active_until` is in the future, the home line shall read "Adam's actively thinking about <title>" and link to its page.
- WHEN an agent updates a `garden_status` entry through EmDash REST or MCP, the site shall reflect it within about a minute with no deploy.

## Design Notes

- **Why a collection, not a plugin:** core REST and MCP already authenticate, authorize and audit writes, and D1 is already bound. A native plugin would add site-authority code to production, and a sandboxed one needs a Worker Loader binding.
- **Why no drafts or revisions:** on a collection without revision support, saves write the content row directly, so a ping is one `PUT` and frequent pings don't pile up revisions. Confirmed in the spike.
- **Token for agents:** a personal access token with `content:read` + `content:write`, on a user whose role can edit published content (Editor). `content:write` can also create entries, which is why unknown slugs are ignored on read (S-4) rather than relied on to be impossible. Agents with MCP sign in with OAuth and pick the same scopes.
- **Status reads:** pages read EmDash directly; the prerendered home hero and the polling hook use `GET /api/garden/status`. Fading is a time comparison on read, so no cleanup is needed. Two agents pinging at once: last write wins (`_rev` makes the loser retry in the helper); fine for a status light.
- **Caching:** the status route sets a 30 s public cache. Garden pages set EmDash's `cacheHint` when Astro's route cache is on, so a ping purges them.
- **New seeds:** seed files ship with the build; run `garden-sync` after a deploy that adds seeds. Without an entry the seed still shows (S-5), just never active.
- **Plants:** seed = mound and seed; growing = stem with two leaves ("sprouting"); ready = taller stem with a bud ("budding"); published = flower ("bloomed").

## Spike results (2026-12-21, local dev)

- `seed/seed.json` now has `garden_status` (also `editLocking: false`, so an admin who has an entry open can't block pings). The local dev-bypass setup applied it.
- Create = `POST /_emdash/api/content/garden_status` with `{ slug, data }` → status `draft`; `POST …/<id>/publish` once → `published` (makes one revision). After that, `PUT …/<id>` with `{ _rev, data: { last_thought_at, active_until } }` keeps `published`, `draftRevisionId: null`, and adds no revisions. `GET …/<id>` returns `data._rev`. `active_until: null` is accepted.
- Anonymous `getEmDashCollection('garden_status')` returns the new values on the next request. Each entry has `id` = the entry slug, and fields sit flat on `entry.data` (`entry.data.last_thought_at`, `entry.data.active_until`), next to system fields like `status` and `updatedAt`.
- A write with no token returns 403 (not 401), which is EmDash's own handling (S-3).
- `emdash-env.d.ts` was regenerated by the dev server to include `garden_status`; keep that change.
- Local dev already has a published `agent-hoarding` entry and a local-only token named "garden-spike (local dev)". For manual checks, create a fresh local token via the dev bypass session (`POST /_emdash/api/admin/api-tokens` with headers `X-EmDash-Request: 1` and `Origin: http://localhost:4321`). Never point the scripts at production.

## Verification

**Commands:**
- `npm run test:run` -- expected: all tests pass, including the new garden tests
- `npm run check` -- expected: no type errors
- `npm run build` -- expected: build succeeds, studio check passes

**Manual checks (dev):**
- `npm run dev`, apply the seed in the local admin, create a dev personal access token, run `garden-sync --apply`, then `garden-ping <slug>`: `/`, `/garden` and `/blog` show the seed as active within a minute; `garden-ping <slug> --done` turns it to "last thinking about".
- The same ping through the local MCP endpoint (`/_emdash/api/mcp`, `content_update`) has the same effect.

## Review Triage Log

| # | Lens | Location | Finding | Verdict | Route | Evidence |
|---|------|----------|---------|---------|-------|----------|
| 1 | quick | src/lib/garden-status.ts `mergeStatus` | Once sync seeds `last_thought_at`, later `tended` edits are ignored | medium | patch | `entry?.lastThoughtAt ?? tendedDate(...)` always prefers the entry, and garden-sync writes one for every seed. Fixed by taking the later of the two dates |
| 2 | quick | src/components/garden/useGardenStatus.ts | Browser cache (max-age=30) can override fresher server-rendered status, pushing updates past ~1 min | medium | patch | The hook's `fetch` had no cache option, and the route sends `public, max-age=30`. Fixed with `cache: 'no-store'` in the hook |
| 3 | quick | src/components/garden/ThinkingLine.tsx | `min-h-5` reserves one line, but the line wraps below md and shifts the hero | low | patch | About 80 mono characters in `max-w-4xl px-6` wraps under ~720px. Direct class fix |
| 4 | quick | scripts/garden-ping.mjs `ping` | Pinging an unpublished entry reports success but changes nothing on the site | low | reject | garden-sync always publishes. It takes an entry created by hand without a publish to hit this, and the fix adds a new guard branch |
| 5 | quick | scripts/garden-emdash.mjs, scripts/garden-sync.mjs | Seed rules drift from src/lib/garden.ts (no BOM strip; date prefix vs exact date) | low | patch | Confirmed against `parseFrontMatter`/`asDate`. Direct corrections |
| 6 | quick | scripts/garden-emdash.mjs | Comment names the non-existent garden-emdash.test.mjs | low | patch | The test file is scripts/garden-scripts.test.mjs |
| 7 | quick | src/lib/garden-markdown.ts | Relative image paths aren't rewritten | low | reject | No seed has images. A correct fix needs raw GitHub URLs, not a one-line change |
