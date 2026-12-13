---
id: spec-022
title: Cut home LCP and blog post blocking time
priority: 3
domain: seo
depends_on: [spec-016]
blocks: []
parallel_safe: false
files:
  - src/pages/index.astro
  - src/pages/blog/[slug].astro
  - src/components/BlogDetailPage.tsx
  - src/components/sections/hero/Hero.tsx
seo_category: technical
impact: medium
effort: medium
---

## Problem
Lighthouse mobile lab run, December 2026, one run each: home performance 83 with LCP 4.1s; the published post 76 with total blocking time 790ms. CLS is good on both. The whole blog post page hydrates with `client:load` (`src/pages/blog/[slug].astro`).

## Reference
Core Web Vitals are a modest ranking input and affect readers. These are lab numbers, not field data.

## Solution
1. Re-run Lighthouse three times per page and take the median before changing anything.
2. Use the report's LCP element and long tasks to find the cause. Likely suspects: the hero's typewriter and reveal animations delaying the largest text, font loading, and hydrating static post content.
3. Hydrate only the interactive parts of a post (`client:idle` or smaller islands).
4. Keep the look and motion; show Adam if a fix changes how the hero appears.

## Verification
Median of three runs: home LCP under 2.5s, post TBT under 200ms.

## Result

Home LCP in local preview went from 5.4s to 1.66s (fonts no longer block, hero subtitle paints at once); CLS rose from 0.006 to 0.049. The post's 790ms blocking time did not reproduce (23, 1, 11ms on the live site), so hydration was left alone. Re-run on the live site after deploy.
