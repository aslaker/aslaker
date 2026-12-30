---
title: 'Slice 1: the blog runs on post files in the repo'
type: feature
ticket: ''
created: '2026-12-27'
status: built
baseline_revision: '1c5bb865defc74a94762de8a4b041f182f91f00c'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/brainstorm-edit-production-content-locally/brainstorm-edit-production-content-locally.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The blog index, post pages, RSS feed, `/blog/<slug>.md` and `llms.txt` read posts from EmDash's D1 database, which ties writing to the production CMS. Slice 1 of the EmDash removal moves the public blog onto Markdown files in the repo.

**Approach:** Posts live in `posts/<slug>/post.md`, read with an Astro content collection (glob loader). Every blog surface renders only `stage: published` files, at the same URLs and with the same output as today. Heroes stay in their current R2 objects and the card and share sizes come from Cloudflare image resizing URLs.

**Decisions:**
- Migrate only the one public post, `the-patterns-didnt-change-the-speed-did`. A second post gets copied into `posts/` by hand later.
- Card and share sizes use Cloudflare image resizing (`/cdn-cgi/image/...`) URLs. Image Transformations is off for the zone today (404); Adam enables it in the dashboard before merging, and the PR says so. Until then heroes don't load, locally or in a preview.

**Success signal:** With EmDash still running, the site's blog renders the same pages, RSS and `.md` output from `posts/` as production does from D1.

## Boundaries & Constraints

**Always:**
- Frontmatter: `title`, `description`, `stage` (seed|growing|ready|published), `publishedAt`, `updatedAt` (optional), `tags` (array, default []), `hero` (R2 key or URL, optional), `heroAlt` (optional, empty = decorative).
- Only `stage: published` posts appear anywhere. Any other stage is a 404 at `/blog/<slug>` and `/blog/<slug>.md`.
- Same URLs; same `.md` output format (front matter title/slug/publishedAt/url, `# title`, body); same headers on `.md`, RSS and `llms.txt`; `<title>` and `og:title` as `<title> | Adam Slaker`.
- Hero 1200x630, card thumbnail 640x336, share image 1200x630 JPEG.
- Pages stay server-rendered on the Worker (no prerender change, no `run_worker_first` change).

**Never:**
- Remove or change EmDash (`src/worker.ts`, D1, `seed/`, admin, cron, `astro.config.mjs` EmDash setup, `src/live.config.ts`), the Writing Studio (`plugins/`), `digital-garden/`, tag pages, scheduling, the sitemap.
- Copy images into git, add Worker secrets or bindings, write production content, create tokens, or run `npm run dev:prod`.
- Commit `_bmad-output/`, `.worktreeinclude`, `_bmad/custom/` or the untracked garden file.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E1 | Published post | `stage: published` | Listed on index, RSS, llms.txt; page and `.md` render | — |
| E2 | Unpublished post | `stage: ready` (or seed/growing) | Absent everywhere; page and `.md` 404 | — |
| E3 | Ordering | several published | Newest `publishedAt` first | — |
| E4 | No hero | `hero` missing | No hero slot, share image falls back to `/og-image.png` | — |
| E5 | Hero key | bare R2 key | Resolves to `https://adamslaker.dev/_emdash/api/media/file/<key>` | — |
| E6 | Hero URL | absolute https URL | Used as is as the resize source | — |
| E7 | Bad frontmatter | unknown `stage`, missing title | Build fails with the content schema error | Astro schema error |
| E8 | Unknown slug | `/blog/nope` | 404 | — |

</frozen-after-approval>

## Code Map

- `src/pages/blog/index.astro`, `src/pages/blog/[slug].astro`, `src/pages/blog/[slug].md.ts`, `src/pages/rss.xml.ts`, `src/pages/llms.txt.ts` -- the five EmDash readers (`getEmDashCollection`/`getEmDashEntry`, `getSeoMeta`, `emdash/ui` `Image` + `PortableText`, `portableTextToMarkdown`). Switch each to `getCollection('posts')` / `getEntry` + `render()`; keep markup, meta tags, headers.
- `src/lib/blog.ts` -- `toWriting`, `readingTime`, `postDescription`, `postToMarkdown` take EmDash `PostEntry`; only the pages above use them. Rewrite for file entries (`{ id, body, data }`); keep `summarize`, `relatedWritings`, `tagsInUse` unchanged.
- `src/lib/blog-images.ts` -- `resizedImageUrl`/`withThumbnails` built on Astro `getImage` (`/_image?href=…`). Replace with pure URL builders; keep size constants.
- `src/lib/blog.test.ts`, `src/lib/blog-images.test.ts` -- update to the new signatures.
- `src/types/index.ts` (`Writing.imageAlt` comment), `src/components/BlogDetailPage.tsx` (slot comments) -- comment-only updates.
- `src/live.config.ts` -- EmDash live collection; leave as is. New `src/content.config.ts` sits beside it.
- `CLAUDE.md`, `.claude/skills/update-site-data/SKILL.md` -- lines saying blog posts live in EmDash.
- Copies fetched from production on 2026-12-27 are in `/tmp/blogmig/` (`post.md` = the public `.md`, `rss.xml`, `post.html`, `index.html`); re-fetch with `curl` if missing.
- Production post: `the-patterns-didnt-change-the-speed-did`, publishedAt `2026-12-08T19:59:39.280Z`, updatedAt `2026-12-08T20:36:04.814Z` (sitemap lastmod), no tags, empty hero alt, hero key `01M9BNX7E9RC6TZN2MPDF4NRFY.01M9BNX9CAYRF51FHEWD2D1Q2C.png`, description = the RSS `<description>` (the EmDash excerpt).

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/posts.ts` -- `postSchema` (zod), `postIdFromPath('<slug>/post.md') → '<slug>'`, `publishedPosts(entries)` (filter `stage === 'published'`, sort by `publishedAt` desc), `heroUrl(hero)` -- one tested home for the loader rules and the filter
- [x] `src/content.config.ts` -- `posts` collection: `glob({ pattern: '*/post.md', base: './posts', generateId })` with `postSchema`
- [x] `posts/the-patterns-didnt-change-the-speed-did/post.md` -- migrated from the public `.md`, RSS and page; body byte-for-byte from the public `.md`
- [x] `src/lib/blog.ts` -- file-entry `toWriting`, `readingTime` (words of the Markdown body), `postDescription`, `postToMarkdown`
- [x] `src/lib/blog-images.ts` -- resize URL builder, `withThumbnails`, hero `srcset` at today's widths (640, 750, 828, 1080, 1200, 1280, 1668, 2048, 2400)
- [x] the five pages -- read the collection through `publishedPosts`; post body from `render(entry)`; hero as `<img slot="hero">` with srcset, `sizes="(min-width: 1200px) 1200px, 100vw"`, 1200x630, eager, `fetchpriority="high"`, `alt={heroAlt}`
- [x] `src/lib/posts.test.ts` + updated tests -- filter, ordering, id from path, schema accept/reject, every real `posts/*/post.md` parses against `postSchema`, hero URL resolution, `.md` output
- [x] `CLAUDE.md`, `update-site-data` skill, comments -- files-based blog

**Acceptance Criteria:**
- WHEN `npm run check`, `npm run test:run` and `npm run build` run, they shall pass.
- WHEN `npm run dev` serves `/blog`, `/blog/the-patterns-didnt-change-the-speed-did`, `/blog/the-patterns-didnt-change-the-speed-did.md`, `/rss.xml` and `/llms.txt`, each shall match production's content (the `.md` body and RSS items identical; page title, description, dates and body text the same).
- WHEN `npm run build` runs, `scripts/check-no-studio.mjs` shall still pass.

## Implementation Notes

- `astro.config.mjs` gets `markdown: { smartypants: false }`, outside the Code Map. Without it Astro curls every `'` in the post and the page text no longer matches production (EmDash rendered straight quotes). It applies to any future `.md`/`.mdx` render; there are none today.
- EmDash SEO panel overrides (robots, custom title/description/og image) and the cache hint are gone; the migrated post used none.
- Hero `<img>` drops EmDash's inline blurred placeholder and now carries `alt=""` (from `heroAlt`).

## Plan Change Log

## Review Triage Log

Pass 1 (quick): 0 high, 1 medium, 5 low, 0 false, 0 maybe-false.

| Finding | Verdict | Route | Evidence |
|---|---|---|---|
| `sync-readme`, `seo`, `blog-router` skills still say posts live in EmDash | medium | defer | Confirmed at the cited lines; the fix edits agent-context files, which this workflow defers. |
| `postDescription` fallback can leak Markdown syntax | low | reject | Only reached when `description` is empty; the one post has one. A fix adds Markdown stripping. |
| `heroUrl` doesn't encode keys; `resizedImageUrl` exact origin match | low | reject | Keys are ULIDs from EmDash uploads; heroes on www/http aren't a case anyone writes. |
| `smartypants: false` not recorded | low | patch | Recorded in Implementation Notes; the code change itself is needed to match production. |
| Hero drops the blurred placeholder | low | reject | Cosmetic; restoring it needs a placeholder generator. |
| Empty `<p></p>` spacers from Portable Text gone | low | reject | Empty paragraphs collapse to zero height; text and `<br>` breaks match. |

## Design Notes

- Pages stay on the Worker: Astro bundles the content store into the server build, so `getCollection` and `render()` work there, and the `.md` route keeps its headers without a `_headers` file.
- Hero is stored as the R2 key; `heroUrl` builds the public URL on EmDash's media route, absolute to `https://adamslaker.dev` so local dev shows the production object. Slice 3 has to replace that route when EmDash goes.
- Resize URL: `https://adamslaker.dev/cdn-cgi/image/width=W,height=H,fit=cover,format=F/<path>`, where `<path>` is the source's path on adamslaker.dev (`/_emdash/api/media/file/<key>`). Absolute so local dev uses production. Format `auto` for cards and the hero srcset, `jpeg` for the share image. A source on another host isn't resized and is used as is, as today.
- No `cacheHint` any more: content only changes on deploy.

## Verification

**Commands:**
- `npm run check` -- expected: 0 errors
- `npm run test:run` -- expected: all pass
- `npm run build` -- expected: success, no-studio check passes

**Manual checks:**
- `npm run dev`, then diff `/blog/<slug>.md` and `/rss.xml` against production with `curl`, and compare page title, meta tags and body text.
