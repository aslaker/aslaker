---
title: 'Local dev against the production database (dev:prod)'
type: feature
ticket: ''
created: '2026-12-21'
status: built
baseline_revision: '058621962288fef273628b8d9453231614c80d95'
route: full
route_source: pinned
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - astro.config.mjs
  - wrangler.jsonc
  - src/middleware.ts
  - package.json
  - .dev.vars.example
  - CLAUDE.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Local dev runs on its own D1 and R2 in `.wrangler/`, so the posts, drafts, media and garden status Adam works with every day exist only in production. Locally he sees an empty or stale site. He wants production to be the source of truth during daily work, with the local server differing only in showing the Writing Studio.

**Approach:** Two scripts. `npm run dev` stays as it is (local D1 and R2, for testing and risky changes). A new `npm run dev:prod` runs the same `astro dev` with the `DB` (D1) and `MEDIA` (R2) bindings connected to production through Cloudflare remote bindings. Everything else stays local: the `SESSION` KV, the `EMDASH_ROOMS` Durable Object, and the cron trigger. Two guards stop local dev from harming production: EmDash's automatic migrations are set to check-only, and the dev-bypass setup route is blocked. Adam signs in under `dev:prod` as one deliberately created, local-only admin user whose passkey is registered for `localhost`, so it cannot sign in on adamslaker.dev.

**Success signal:** `npm run dev:prod` shows the live posts and the admin's drafts and media at `localhost:4321`, the Writing Studio appears, Adam signs in as the local admin, and with a newer pending EmDash migration the server refuses to start instead of migrating production.

## Boundaries & Constraints

**Always:**
- `dev:prod` sets `EMDASH_MIGRATIONS_MODE=check`. Pending migrations stop the server with an error; production is migrated only by a deploy.
- `dev:prod` blocks `/_emdash/api/setup/dev-bypass` and `/_emdash/api/auth/dev-bypass` (403 before EmDash runs them). That route applies `seed.json` and creates the `dev@emdash.local` admin, which must never happen against production.
- Only `DB` and `MEDIA` are remote. `SESSION`, `EMDASH_ROOMS` and cron stay local.
- `wrangler.jsonc` is unchanged and stays the deploy config. The remote variant is generated from it on each `dev:prod` start (never hand-edited, gitignored) so the two cannot drift.
- The terminal and the site show a clear "PRODUCTION DATA" marker while `dev:prod` runs.
- `npm run dev` behaves exactly as before.
- The local admin user is created by Adam, not by the agent. The agent never runs `dev:prod` against production; it works only with `npm run dev` and documents the steps.
- Ships as a GitHub **draft** PR. No merge, no deploy.

**Never:**
- No writes to production from tests, CI or the build.
- No production credentials in the repo. Remote bindings use Adam's own `wrangler login`.
- No sync or copy job between databases (a `db:pull` snapshot script is a possible follow-up, not this change).
- No change to the Writing Studio's dev-only registration (it already follows `astro dev`).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| P-1 | Start prod mode | `npm run dev:prod`, logged in to wrangler | Site and admin read production D1/R2; Writing Studio shown; marker visible | — |
| P-2 | Not logged in | no `wrangler login` | Server exits with a message to run `wrangler login` | Clear error, no fallback to local data |
| P-3 | Pending migration | branch EmDash newer than production schema | Server refuses with EmDash's pending-migrations error | No migration runs |
| P-4 | Dev-bypass hit | GET/POST to either dev-bypass route in prod mode | 403 with a message pointing to the local admin steps | Nothing written |
| P-5 | Local admin sign-in | local admin passkey at `localhost:4321` | Signed in; can use admin and Writing Studio | — |
| P-6 | Local admin on prod site | same passkey at adamslaker.dev | Fails (passkey bound to `localhost`) | EmDash's normal sign-in failure |
| P-7 | Plain dev | `npm run dev` | Unchanged: local D1/R2, dev-bypass works | — |
| P-8 | Port override | `npm run dev:prod -- --port 4400` | Works; `siteUrl` follows the port | Passkey must have been registered on the same origin; documented |

</frozen-after-approval>

## Code Map

- `astro.config.mjs` -- `cloudflare()` adapter. Its options include `configPath` and `remoteBindings` (from `@cloudflare/vite-plugin`). In prod mode pass `configPath` to the generated config. `isDev` and `devPort` logic stays as it is.
- `wrangler.jsonc` -- deploy config; source for the generated remote variant. Unchanged.
- `src/middleware.ts` -- existing Astro middleware; add the dev-bypass block when prod mode is on (spike confirms it runs before EmDash's injected route).
- `node_modules/emdash` -- `migrations` config modes `auto | check | manual`; `EMDASH_MIGRATIONS_MODE` overrides it. Dev default is `auto`.
- `package.json` -- scripts.
- `.gitignore` -- `.wrangler/` already ignored; the generated config goes there.

## Tasks & Acceptance

**Execution:**
- [x] **Spike first (no production):** confirm (a) the adapter's `configPath` accepts a generated file under `.wrangler/` and `"remote": true` on a D1 and R2 binding switches them to remote in `astro dev`; (b) `src/middleware.ts` runs before EmDash's dev-bypass route; (c) `EMDASH_MIGRATIONS_MODE=check` is honored by the dev server. Check (a) with `"remote": true` pointing at a throwaway D1/R2 only if Adam provides one; otherwise verify it from adapter source and leave the live check to Adam. Stop and report if any fails.
- [x] `scripts/dev-prod.mjs` -- reads `wrangler.jsonc` (JSONC-aware), sets `"remote": true` on the `DB` and `MEDIA` bindings only, writes `.wrangler/dev-prod.wrangler.jsonc`, checks `wrangler whoami` (P-2), prints the production-data warning, then runs `astro dev` with `EMDASH_DEV_TARGET=prod` and `EMDASH_MIGRATIONS_MODE=check`, passing extra args through (P-8).
- [x] `astro.config.mjs` -- when `EMDASH_DEV_TARGET=prod`, pass `configPath: '.wrangler/dev-prod.wrangler.jsonc'` to `cloudflare()`; otherwise unchanged.
- [x] `src/middleware.ts` -- in prod mode, 403 the two dev-bypass routes (P-4) and add a small fixed "PRODUCTION DATA" banner to HTML responses (or the admin and site layouts, whichever the spike shows is cleaner).
- [x] `src/lib/dev-target.ts` + test -- one place that reads the target and builds the remote config, unit-tested (binding selection, other bindings untouched, unknown target rejected).
- [x] `package.json` -- add `"dev:prod": "node scripts/dev-prod.mjs"`.
- [x] `docs/dev-against-production.md` -- what `dev:prod` does, what is remote, the guards, D1 Time Travel as the undo for database mistakes (R2 deletes have no undo), and the one-time local admin setup:
  1. In the production admin (adamslaker.dev), invite a new Admin user with an address Adam owns (for example a `+local` alias).
  2. Copy the invite link from the Users page, change its host to `http://localhost:4321`, and open it while `npm run dev:prod` runs.
  3. Register a passkey there. It is bound to `localhost`, so this user can only sign in locally (P-5, P-6).
  The spike checks that EmDash accepts the invite on the localhost origin; if it does not, the doc gives the fallback Adam approves at that point.
- [x] `CLAUDE.md` + `.dev.vars.example` -- document `dev:prod`, the two-script split and the guards.

**Acceptance Criteria:**
- WHEN Adam runs `npm run dev:prod` while logged in to wrangler, the local site and admin shall show production posts, drafts and media, and the Writing Studio shall be available.
- WHEN production has fewer migrations than the local EmDash version, `dev:prod` shall not start and shall not change the database.
- WHILE `dev:prod` runs, both dev-bypass routes shall return 403 and write nothing.
- WHEN Adam runs `npm run dev`, behavior shall be unchanged from today.

## Design Notes

- **Remote bindings, not a sync:** live reads and writes, no copy job, no drift. The cost is network latency per query and real consequences for every save.
- **Generated config instead of a second hand-written wrangler file:** the deploy config stays the single source; the remote variant is derived on start. The adapter does not expose the Vite plugin's config customizer, so a file is needed.
- **Why block dev-bypass rather than make it safe:** it applies the seed and creates an admin user by design; no option makes that harmless against production.
- **Local admin through EmDash's own invite:** no custom auth code, and the passkey's origin binding limits the account to localhost. The account is still a real Admin in the production database; revoke it from the Users page if a laptop is lost. Under the 4-role model, Admin is needed for the Writing Studio's plugin page.
- **Garden plan:** unaffected. Its spike runs under `npm run dev`; under `dev:prod` the real `garden_status` entries show.
- **Follow-up, not now:** `npm run db:pull` (export production D1 into local) for prod-like data with no risk.

## Verification

**Commands:**
- `npm run test:run` -- all tests pass, including `dev-target` tests
- `npm run check` -- no type errors
- `npm run build` -- succeeds; generated config not used by the build

**Manual checks (Adam, against production):**
- `npm run dev:prod`: live posts and drafts show; banner visible; dev-bypass returns 403; local admin signs in at localhost and fails at adamslaker.dev.
- `npm run dev`: dev-bypass still works against local data.

## Review Triage Log

| # | Finding | Verdict | Route | Evidence |
|---|---------|---------|-------|----------|
| 1 | Pending migrations give per-request 503s; AC says `dev:prod` shall not start | medium | patch | EmDash `check` mode runs per request (`enforceRuntimeMigrationPolicy`). `emdash migrate --check --from-config --wrangler-config` exists in v1.7.1, so the script can check before spawning `astro dev`. |
| 2 | First request registers the Writing Studio plugin and writes a `_plugin_state` row to production D1 | low | patch (doc) | `installUnrecordedConfigPlugins` → `createActiveIfAbsent` runs against `DB`. Showing the Studio requires registration (intent), so document it; effect on the deployed Worker unverified. |
| 3 | `.dev.vars` overrides the guard vars (`EMDASH_MIGRATIONS_MODE`, `EMDASH_DEV_TARGET`) because the script links it next to the generated config | high | patch | Wrangler gives `.dev.vars` precedence over config `vars`; a leftover `EMDASH_MIGRATIONS_MODE=auto` would migrate production. |
| 4 | Middleware guards (403, 204) have no tests | medium | patch | Only pure helpers are tested; `onRequest` branches are not. |
| 5 | Dev scheduler 204 is beyond the plan | false | rejected | Frozen Always says cron stays local; `/_emdash/api/dev/scheduled-tasks` is EmDash's dev stand-in for cron, so blocking it implements that constraint. |
