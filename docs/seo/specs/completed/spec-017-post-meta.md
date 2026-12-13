---
id: spec-017
title: Give posts a short description and honor EmDash SEO fields
priority: 2
domain: seo
depends_on: []
blocks: []
parallel_safe: false
files:
  - src/pages/blog/[slug].astro
  - src/lib/blog.ts
  - src/lib/blog.test.ts
seo_category: meta
impact: high
effort: low
---

## Problem
The one published post has a 646-character, multi-line meta description: its excerpt is used as is (`src/pages/blog/[slug].astro:32`). The `posts` collection supports `seo` (`seed/seed.json`), but the page ignores whatever is entered there.

## Reference
Search results truncate long descriptions or replace them. The description is also what many AI tools and link previews quote.

## Solution
1. Description order: EmDash SEO description, else excerpt. Collapse whitespace and cut at a word boundary at 160 characters. Do the same for title and image if EmDash exposes SEO overrides (check EmDash docs for the current helper).
2. Add tests for long, multi-line and empty excerpts (fall back to the first paragraph).
3. Manual (Adam): write a 120-160 character excerpt for the existing post. The list page shows the same field, so it improves too.

## Verification
`description 50-170 chars, one line` passes for every post in `check-live.mjs`.
