---
id: 2
type: story
title: "Post list and read-only posts"
parent: epic-git-backed-writing-studio
covers: [REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-29, REQ-79, REQ-87, REQ-101]
okrs: []
invariants: [INV-4, INV-6, INV-7]
context: [_bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Main.dc.html, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/BadgeStates.dc.html, plugins/writing-studio/src/server/integration.mjs, plugins/writing-studio/src/server/middleware.ts, plugins/writing-studio/src/server/files.ts, src/lib/posts.ts, posts/README.md]
after: [1]
refined: true
hitl: false
risk: medium
---

# Post list and read-only posts

## Description

The dev-only studio page at `/studio` lists every post folder, pins this worktree's post, and opens every other post read-only. This is the first story on the new page, so it also proves the route, the post files reader and the read side of git that ST-3 to ST-6 build on.

## Requirements

- **REQ-101 — Studio route:** WHILE `astro dev` runs, the studio shall serve its page at `/studio`.
- **REQ-101.1 — No route in production:** The production build shall contain no `/studio` route.
- **REQ-01 — List every post:** The studio shall list one row for every folder in `posts/`.
- **REQ-01.1 — Row fields:** Each post row shall show the title, slug, stage, step, source and last-updated time.
- **REQ-02 — Pin this worktree's post:** WHILE the branch is `blog/<slug>` and `posts/<slug>/` exists, the studio shall pin that post's row at the top.
- **REQ-03 — Read-only rows:** The studio shall label every row other than this worktree's post "Read-only".
- **REQ-29 — Read-only workspace:** WHILE a read-only post is open, the studio shall make the editor non-editable.
- **REQ-29.1 — No agent actions:** WHILE a read-only post is open, the studio shall disable every agent action, with the badge reason as its tooltip.
- **REQ-29.2 — Not a blog branch:** WHILE the branch is not `blog/<slug>`, the studio shall open every post read-only.
- **REQ-04 — Copy start command:** WHEN Adam opens a read-only post, the studio shall offer a copy button for `/start-writing <slug>`.
- **REQ-05 — Bad front matter row:** IF a post's front matter fails `postSchema`, THEN the studio shall show its row with an inline error naming the field.
- **REQ-05.1 — Raw view:** WHEN Adam opens a post whose front matter fails validation, the studio shall show the raw file read-only.
- **REQ-06 — List load error:** IF the studio can't read `posts/`, THEN the studio shall show an inline error with Retry instead of any rows.
- **REQ-07 — Provenance line:** The studio shall show who made a post's first commit and how long ago, from its trailers, for example "Planted by Duet · 2 days ago".
- **REQ-79 — Outside commits:** IF a post's first commit has no `Studio-Author` trailer, THEN the studio shall show "Outside studio · <git author>".
- **REQ-09.1 — Step from trailer:** The studio shall take a post's step from the newest commit for the post carrying a `Studio-Step` trailer.
- **REQ-08 — Entry step:** IF a post has no commit with a `Studio-Step` trailer, THEN the studio shall open it at the step its stage maps to.
- **REQ-87 — Color plus name:** The studio shall pair every author and status color with a name or an icon.

## Invariants & Boundaries

- Binding invariants: `INV-4` (one writable post), `INV-6` (dev-only), `INV-7` (no token in the browser)
- Must not change: the old EmDash Writing Studio page and its routes keep working beside `/studio` until ST-6 removes them (AD-3).
- Must not change: the site's `postSchema` and `posts` collection; the studio imports `postSchema`, it does not copy it.
- Must not change: History stays enabled on a read-only post. ST-5 builds the drawer; this story only leaves its entry point active.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-101, REQ-101.1 | `npm run dev`, then `npm run build` | `/studio` loads under dev; the build passes `check-no-studio` and `dist/` has no `/studio` page | Integration test plus `npm run build` |
| REQ-01, REQ-01.1, REQ-02 | Fixture repo on `blog/b` with posts `a`, `b`, `c` | Three rows with all six fields; `b` is first and pinned | Server test on `GET /__studio/posts` plus component test |
| REQ-03, REQ-29, REQ-29.1, REQ-04 | Open `a` on `blog/b` | Row says "Read-only"; editor is not editable; agent buttons are disabled; copy button copies `/start-writing a`; badge reads `Read-only · this worktree is for b` | Component test |
| REQ-29.2 | Branch `main` | Every row read-only; badge reads `Read-only · on main, not blog/<slug>` | Server and component test |
| REQ-05, REQ-05.1 | `post.md` with `stage: drafting` | Row stays with an inline error naming `stage`; opening it shows the raw file, read-only | Server test plus component test |
| REQ-06 | `posts/` unreadable | Inline error with Retry; no rows | Server test with a failing reader |
| REQ-07, REQ-79 | First commit with `Studio-Author: agent`, `Studio-Agent: duet`; another with no trailers | "Planted by Duet · <age>"; "Outside studio · <git author>" | Test against a real temp git repo |
| REQ-09.1 | Post whose newest trailered commit has `Studio-Step: shape`; a Duet seed with `Studio-Step: seed` | Step column reads Shape; Seed | Test against a real temp git repo |
| REQ-08 | Posts at `seed`, `growing`, `ready`, `draft`, `published` with no studio commits | Seed, Seed, Draft, Revise, Revise | Unit test on the step resolver |
| REQ-87 | Every author chip and status dot | Each carries a text label or an icon | Component test |
| INV-4 | The slug guard asked about a slug other than this worktree's post | Refused; ST-3's write routes use this guard and answer `403` | Unit test on the slug guard |

Verify: Under `npm run dev` in a `blog/<slug>` worktree, open `/studio`: this worktree's post is pinned at the top, another post opens read-only with the copy button for `/start-writing <other>`, and `npm run build` still passes.

## References

- parent — _bmad-output/epic-git-backed-writing-studio/epic-git-backed-writing-studio.md, section Requirements
- prd — _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md, section Journeys and flows (UJ-1 beat 3, UJ-3)
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#information-architecture
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#flow-c-adam-opens-a-post-that-isnt-this-worktrees
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#state-patterns
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#save-badge-states
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Main.dc.html
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/BadgeStates.dc.html
- architecture — _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md (Post files, HTTP API, AD-2, AD-3, AD-5)

## Notes

- Assumption: this story starts `server/git.ts` with its read side only (branch, `HEAD`, post log with trailers); ST-3 adds commits, pushes, PRs and the queue. That keeps git calls in the one module AD-4 names.
- REQ-09.1 is the trailer half of REQ-09 (ST-3): ST-1's outside agent guide gives planted commits `Studio-Step: seed`, so the step column needs it here. ST-3 adds the `.studio/step/` half.
- New page code goes in `plugins/writing-studio/src/app/` (architecture, Codebase grounding), not `src/admin/`, which ST-6 deletes.
- Assumption: the badge here shows only the two read-only states and a neutral state for this worktree's post; ST-3 adds the full 13-state `badgeState()`.
- Open question (architecture): does `injectRoute` with `client:only` work under the Cloudflare adapter in `astro dev`? If not, serve the shell through `server.transformIndexHtml` (AD-3 fallback).
