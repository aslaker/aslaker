---
id: spec-014
title: Redirect every non-canonical host, including prerendered pages
priority: 1
domain: seo
depends_on: []
blocks: []
parallel_safe: true
files:
  - wrangler.jsonc
  - src/worker.ts
seo_category: technical
impact: high
effort: low
---

## Problem
`https://www.adamslaker.dev/`, `https://adamslaker.com/` and `https://www.adamslaker.com/` return 200 with the full home page, while `/blog` on the same hosts returns 301. The home page is prerendered, so Cloudflare serves it as a static asset without running `redirectToPrimary` (`src/worker.ts:25`). `wrangler.jsonc` has no `assets.run_worker_first`. `http://adamslaker.dev/` also returns 200.

## Reference
Four hosts serving the same home page split its link signals. The canonical tag is only a hint; a 301 is decisive.

## Solution
1. In `wrangler.jsonc`, add an `assets` block with `run_worker_first` so HTML routes reach the Worker. Start with `["/*", "!/_astro/*", "!/fonts/*"]`. Confirm the syntax against current Cloudflare docs and that the adapter keeps its own assets settings.
2. In `redirectToPrimary`, also redirect `http:` requests for `adamslaker.dev`. Leave localhost and workers.dev alone.
3. Add tests for both cases.
4. Manual (Adam): turn on "Always Use HTTPS" for both zones in the Cloudflare dashboard.

## Verification
After deploy, every line under `# Hosts` in `node .claude/skills/seo/scripts/check-live.mjs` passes. `npm run test:run` passes.
