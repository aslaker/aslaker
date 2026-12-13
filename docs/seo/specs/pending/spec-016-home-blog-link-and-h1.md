---
id: spec-016
title: Link to the blog in the home HTML and keep one H1
priority: 1
domain: seo
depends_on: []
blocks: []
parallel_safe: false
files:
  - src/components/PortfolioApp.tsx
  - src/data/site-data.ts
  - src/pages/index.astro
  - src/components/sections/contact/ContactSection.tsx
seo_category: structure
impact: high
effort: low
---

## Problem
- The home HTML has no link to `/blog`. `PortfolioApp.tsx:64-72` adds it only after fetching `/blog-status.json` in the browser, so crawlers that don't run JavaScript never see a path from the home page to the posts.
- The home page has two H1s: `Hero.tsx:140` and `ContactSection.tsx:113`.

## Reference
The home page is the strongest page; its links pass authority to the blog, which is where citations come from.

## Solution
1. Posts exist now, so show the Blog link in the server-rendered navigation always. Remove `withBlogNav`, the `hasPosts` state and `blog-status.json` if nothing else uses them, and update their tests.
2. Change the contact heading to `h2`, keeping its classes. Check whether `ContactSection` is used as a standalone page anywhere first.
3. Check the hero H1 reads "Adam Slaker" as one word to crawlers and screen readers despite the letter-by-letter animation (it extracts as `Adam Slaker A d a m S l a k e r`).

## Verification
`home HTML links to /blog without JavaScript` and `/ has one h1` pass in `check-live.mjs` against `npm run preview`.
