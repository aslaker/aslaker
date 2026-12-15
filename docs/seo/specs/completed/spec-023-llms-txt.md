---
id: spec-023
title: Publish llms.txt and advertise the Markdown copy of each post
priority: 4
domain: seo
depends_on: [spec-019, spec-020]
blocks: []
parallel_safe: false
files:
  - src/pages/llms.txt.ts
  - src/pages/blog/[slug].astro
seo_category: technical
impact: low
effort: low
---

## Problem
`/llms.txt` returns 404. Posts have a Markdown copy at `/blog/<slug>.md` that nothing links to.

## Reference
Google does not use `llms.txt`. Some other tools may read it. Cheap, and matches the consulting monorepo's approach; expect no ranking change.

## Solution
1. `src/pages/llms.txt.ts`, rendered on the Worker so new posts appear: who Adam is (from `site-data.ts`), links to `/about`, `/consulting`, and every post's `.md` URL with its excerpt.
2. Add `<link rel="alternate" type="text/markdown" href="/blog/<slug>.md">` to post pages.
3. Serve the `.md` route with `X-Robots-Tag: noindex` and a `Link` header naming the HTML page as canonical, so the copy can't compete with the post.

## Verification
`/llms.txt exists` passes; `curl -I` on a `.md` URL shows both headers.
