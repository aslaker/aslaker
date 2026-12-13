---
id: spec-018
title: Add linked JSON-LD for Adam, the site and every post
priority: 2
domain: seo
depends_on: [spec-017]
blocks: [spec-019, spec-020]
parallel_safe: false
files:
  - src/lib/schema.ts
  - src/pages/index.astro
  - src/pages/blog/index.astro
  - src/pages/blog/[slug].astro
  - src/components/sections/blog/BlogDetail.tsx
  - src/lib/blog.ts
  - src/types/index.ts
seo_category: structure
impact: high
effort: medium
---

## Problem
No page has any JSON-LD. Posts show no author name linked to a bio and no update date.

## Reference
This is how search engines connect the site, the posts, the GitHub and LinkedIn profiles and LocalTech Labs into one person. See "Structured data" and "Entity facts" in `.claude/skills/seo/references/strategy.md`.

## Solution
1. Create `src/lib/schema.ts` with builders for `Person`, `Organization`, `WebSite`, `BlogPosting` and `BreadcrumbList`, using the `@id`s in the strategy. Take facts from `site-data.ts`; add location and business fields there.
2. Render one `@graph` per page in a `<script type="application/ld+json">`. Escape `<` as `<` so post text can't close the script tag.
3. `BlogPosting`: headline, description, image (absolute), datePublished, dateModified (from the EmDash entry's updated time), author with `@id`, name and url, `keywords` from tags.
4. In `BlogDetail.tsx`, show "Adam Slaker" linked to `/about` (or `/#about` until spec-019 lands), the publish date, and "Updated" when it differs.
5. Tests for the builders.

## Verification
`has valid JSON-LD` passes for all pages. Paste one post URL into https://validator.schema.org/ with no errors.
