---
id: spec-015
title: Put every post in the declared sitemap and use one URL form
priority: 1
domain: seo
depends_on: []
blocks: []
parallel_safe: false
files:
  - public/robots.txt
  - astro.config.mjs
  - src/pages/rss.xml.ts
  - src/pages/blog/index.astro
seo_category: technical
impact: high
effort: low
---

## Problem
- `robots.txt` declares only `/sitemap-index.xml` (from `@astrojs/sitemap`), which lists no blog posts. Posts appear only in EmDash's `/sitemap.xml`, which nothing declares.
- The declared sitemap lists `/_emdash/visual-editing/comments/`.
- It lists `/blog/`, and RSS links use a trailing slash (`src/pages/rss.xml.ts:23`), while post canonicals have none (`src/pages/blog/[slug].astro:33`). Both forms return 200.
- `/blog` has no canonical tag (`src/pages/blog/index.astro`).

## Reference
Sitemaps are how new posts get discovered on a site with few inbound links. Mixed URL forms make duplicates.

## Solution
1. No trailing slash is the canonical form.
2. In `robots.txt`, declare `https://adamslaker.dev/sitemap.xml` as well.
3. In `astro.config.mjs`, give `sitemap()` a `filter` that drops `/_emdash` and a `serialize` that strips trailing slashes. Make sure new prerendered pages (`/about`, `/consulting`) are picked up.
4. Remove the trailing slash from RSS item links (check `@astrojs/rss`'s `trailingSlash: false` option).
5. Add `<link rel="canonical" href="https://adamslaker.dev/blog">` to the blog index.
6. Leave the `/blog/` route answering; the canonical covers it.

## Verification
The `# Discovery` section of `check-live.mjs` passes, and `/blog canonical points at itself` passes.
