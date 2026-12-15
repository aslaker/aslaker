---
id: spec-019
title: Add an /about page as Adam's author page
priority: 2
domain: seo
depends_on: [spec-018]
blocks: []
parallel_safe: false
files:
  - src/pages/about.astro
  - src/data/site-data.ts
  - src/lib/schema.ts
seo_category: content
impact: high
effort: medium
---

## Problem
There is no URL that answers "who is Adam Slaker and why trust them". The about content is interests (tabletop games, board games, biking) on the single home page.

## Reference
Posts need an author page to point at. It is the main place to show first-hand experience.

## Solution
1. Prerendered `src/pages/about.astro`, using the site's existing shell and styles.
2. Content: who Adam is, Madison, Wisconsin, what they build, only the projects Adam co-founded, with what each taught them (no employer), speaking, links to GitHub, LinkedIn and LocalTech Labs, recent posts. Interests can stay, lower down.
3. **Adam supplies the bio and experience.** Draft from `site-data.ts` only, mark gaps clearly, and do not invent history, clients or numbers.
4. `ProfilePage` JSON-LD with the person as `mainEntity`; canonical, title "About Adam Slaker | Agentic Engineer in Madison, WI", description, OG tags.
5. Link it from the navigation and every post byline.

## Verification
`/about` passes all per-page lines in `check-live.mjs` and appears in the sitemap.
