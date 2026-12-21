---
title: 'Digital garden page with live "thinking about" status'
type: feature
ticket: ''
created: '2026-12-21'
status: draft
baseline_revision: 'd38a6ed0ac9e19ef173195a909a05bff0da5c018'
route: full
route_source: auto
risk: medium
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - digital-garden/README.md
  - wrangler.jsonc
  - src/pages/blog/index.astro
  - src/components/BlogListPage.tsx
  - src/components/sections/hero/Hero.tsx
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The digital garden lives only in the repo, so visitors can't see the ideas Adam is growing or what he is thinking about right now. Adam wants his thought process visible: "actively thinking" when an agent is working on a seed with him, fading to "last thinking about" afterwards, and any agent (not just Claude Duet) able to report it.

**Approach:** An agent-agnostic status endpoint on the Worker (bearer token, state in KV) records which seeds are being thought about. A new `/garden` page shows every seed as a plant whose growth follows its `stage`, with live "thinking now" or "last thought about" status. The home page gets a one-line "Adam's actively thinking about…" / "Adam was last thinking about… 2 hours ago" link, and the blog page gets a small "Growing in the garden" strip linking to `/garden`. Look follows the Claude Design canvas "Digital garden page design".

**Success signal:** With `GARDEN_STATUS_TOKEN` set, a `curl` POST naming a seed makes the home line and that seed's plant show "thinking now" within a minute, and 15 minutes with no ping turns both to "last thinking about … ago".

## Boundaries & Constraints

**Always:**
- The POST requires `Authorization: Bearer <GARDEN_STATUS_TOKEN>`; a missing or wrong token gets 401, an unset secret gets 503. Token compare is constant-time.
- Only slugs of real, listed seeds are accepted; anything else gets 400. Seed titles and text shown on the site come from the repo files, never from the request.
- "Active" fades on its own after 15 minutes with no new ping (no cleanup job). "Last thought about" never expires.
- All motion stops under `prefers-reduced-motion`; content shows without JavaScript (status line is an enhancement).
- Ships as a GitHub **draft** PR. No merge, no deploy, no secret set by the agent.

**Never:**
- No Durable Objects, websockets or cron for this; polling about once a minute is enough.
- Don't reuse the Writing Studio's `plugins/writing-studio/src/server/files.ts` (Node-only, dev-only, INV-1 of that epic).
- Don't wire pings into other workflows or skills; only document a suggested helper.
- Don't change seed files' content, beyond an opt-out flag on the studio smoke test.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| S-1 | Ping active | POST `{"seeds":["agent-hoarding"]}` + valid token | 200; seed active until now+15 min; `last` = now | No error expected |
| S-2 | Ping done | POST `{"seeds":[…],"state":"resting"}` | active cleared; `last` = now | No error expected |
| S-3 | Bad token | no/wrong bearer | 401, nothing stored | JSON error |
| S-4 | Secret unset | no `GARDEN_STATUS_TOKEN` | 503 | JSON error |
| S-5 | Unknown slug / bad body | slug not a listed seed, empty list, non-JSON | 400, nothing stored | JSON error naming the problem |
| S-6 | Read status | GET | seeds with `title`, `stage`, `active`, `lastThoughtAt`; active first, then most recent | Short public cache |
| S-7 | No pings ever | empty KV | `lastThoughtAt` falls back to the seed's `tended` date | No error expected |
| S-8 | Expired active | ping 16 min ago | `active: false`, shown as "last thinking about … 16 minutes ago" | No error expected |

</frozen-after-approval>

## Code Map

- `src/worker.ts` -- Worker entry (EmDashWorker subclass). Leave as is; Astro API routes run through it.
- `wrangler.jsonc` -- bindings. KV `SESSION` exists (EmDash/Astro sessions). `run_worker_first` must list top-level prerendered pages (checked by `src/lib/prerendered.test.ts`); new garden pages are server-rendered, so no change there.
- `src/pages/llms.txt.ts` -- pattern for an `APIRoute` rendered on the Worker.
- `src/pages/blog/index.astro` + `src/components/BlogListPage.tsx` -- blog page; add the strip above `BlogList`.
- `src/components/sections/hero/Hero.tsx` -- home hero (prerendered, `client:load`); add the status line at the top of the hero content.
- `src/components/pages/ContentPageView.tsx`, `src/components/shell/AppShell` -- page chrome to reuse for `/garden`.
- `digital-garden/*.md` -- seeds; front matter `stage`, `planted`, `tended`, `title`; text under `## Seed`. `README.md`, `_template.md`, `_guiding-idea.md` are not seeds. `studio-smoke-test.md` is a test file.
- `src/styles/global.css` (Motion section) -- add garden keyframes there with the reduced-motion off switch.

## Tasks & Acceptance

**Execution:**
- [ ] `src/lib/garden.ts` -- load seeds with `import.meta.glob('/digital-garden/*.md', { eager: true })`; skip `_*`, `README`, and `listed: false`; title = front matter `title` or the slug in words; `seed` = first paragraph under `## Seed` -- one source for pages and API.
- [ ] `src/lib/garden-status.ts` -- pure logic: parse/validate POST body, apply ping to a status record, merge record + seeds into the GET shape, relative-time text, constant-time token check. Takes a KV-like `{get, put}` so it is testable.
- [ ] `src/lib/garden-status.test.ts`, `src/lib/garden.test.ts` -- unit-test S-1..S-8 and seed loading.
- [ ] `src/pages/api/garden/status.ts` -- GET and POST; reads `env` from `cloudflare:workers`; one KV key `garden:status` (JSON) in `SESSION`.
- [ ] `src/components/garden/useGardenStatus.ts` -- fetch on mount, poll every 60 s, pause when the tab is hidden.
- [ ] `src/components/garden/ThinkingLine.tsx` -- the home line (active / last / hidden when nothing).
- [ ] `src/components/garden/GardenPage.tsx`, `Plant.tsx` -- garden layout from the design: beds by stage, SVG plant per stage, active plant sways and glows.
- [ ] `src/pages/garden/index.astro`, `src/pages/garden/[slug].astro` -- list page and one page per seed (rendered Markdown, links to other seeds rewritten to `/garden/<slug>`, other relative links to GitHub).
- [ ] `src/components/garden/GardenStrip.tsx` + `BlogListPage.tsx` -- strip at the top of the blog.
- [ ] `src/components/sections/hero/Hero.tsx` -- mount `ThinkingLine`.
- [ ] `digital-garden/studio-smoke-test.md` -- add `listed: false`; `digital-garden/README.md` -- the folder is now shown at `/garden`, document `listed` and the status ping.
- [ ] `.dev.vars.example`, `CLAUDE.md` -- document `GARDEN_STATUS_TOKEN` and the garden files.

**Acceptance Criteria:**
- WHEN a visitor opens `/garden`, the page shall list every listed seed grouped by stage with its title, seed sentence and status.
- WHEN a visitor opens `/garden/<slug>`, the page shall show that seed's full notes and its status; an unknown slug shall 404.
- WHEN the blog page loads, it shall show a strip linking to `/garden` with the seed count.
- WHILE a seed is active, the home line shall read "Adam's actively thinking about <title>" and link to its page.

## Design Notes

- One KV value (`garden:status` = `{ "<slug>": { "last": iso, "activeUntil": iso } }`) instead of a key per seed: GET costs one KV read and no `list` calls (free plan allows 1,000 lists a day). Fading is a time comparison on read, so no TTL or cleanup is needed. Two agents pinging in the same instant can lose one write; acceptable for a status light.
- Reuse the `SESSION` KV namespace with a `garden:` key prefix so the PR needs no new namespace id. A dedicated namespace is a two-line follow-up if Adam prefers.
- Garden pages render on the Worker (not prerendered) so `run_worker_first` stays as is; seeds are bundled at build, so a new seed shows after the next deploy.
- Plants: seed = mound and seed; growing = stem with two leaves ("sprouting"); ready = taller stem with a bud ("budding"); published = flower ("bloomed").

## Verification

**Commands:**
- `npm run test:run` -- expected: all tests pass, including the new garden tests
- `npm run check` -- expected: no type errors
- `npm run build` -- expected: build succeeds, studio check passes

**Manual checks (if no CLI):**
- `npm run dev`, then POST to `/api/garden/status` with a test token in `.dev.vars`; `/`, `/garden` and `/blog` show the seed as active, and a `"state":"resting"` ping turns it to "last thinking about".
