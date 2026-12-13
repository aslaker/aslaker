---
id: spec-020
title: Add a /consulting page for services and areas served
priority: 2
domain: seo
depends_on: [spec-018]
blocks: []
parallel_safe: false
files:
  - src/pages/consulting.astro
  - src/data/site-data.ts
  - src/lib/schema.ts
  - src/pages/index.astro
seo_category: content
impact: high
effort: medium
---

## Problem
"AI consultant" and "fractional CTO" have no page of their own, and no page mentions Madison, Wisconsin, Dane County or Milwaukee.

## Reference
Local and service searches rank a page about that service in that place. Three short cards inside the home page can't.

## Solution
1. Prerendered `src/pages/consulting.astro`, reusing `services` from `site-data.ts` and the existing contact flow.
2. A section each for AI consulting, fractional CTO and speaking: who it's for, what an engagement looks like, what you get, linked to relevant projects and posts.
3. A short "Where I work" section: based in Madison, in person across Dane County and the Milwaukee area, remote nationwide. State that work is billed through LocalTech Labs.
4. **Adam confirms** the engagement details and in-person radius before this ships. No invented outcomes or prices.
5. `Service` JSON-LD per offering with `areaServed`; title "AI Consultant & Fractional CTO in Madison, WI | Adam Slaker".
6. Link from the home consulting section and navigation. Do not create per-city pages.

## Verification
`/consulting` passes all per-page lines in `check-live.mjs`; the page text includes Madison, Dane County and Milwaukee.
