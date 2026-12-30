---
title: 'ST-1: outside agents plant posts, and the site accepts them'
type: feature
ticket: '1'
created: '2026-12-29'
status: done
baseline_revision: 'e02234f2a70aea99e21db112460eec1a81a44ffc'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** REQ-77, REQ-78, REQ-80, REQ-82, REQ-83, REQ-84, REQ-89 (KR-2, KR-3), REQ-94, REQ-100, INV-10

**Problem:** Outside agents still plant ideas in `digital-garden/` and drafts in `blog-drafts/`, so nothing lands in post folders with trailers. The posts schema also can't hold a studio post: there's no `draft` stage, no `excerpt`, `point` or `audience`, and `publishedAt` and `description` are required. The site can't tell an excerpt from a description, and nothing reports trailer coverage.

**Approach:**
- Widen `postSchema` per AD-6, and wire the excerpt and description into the site.
- Write the outside agent guide `posts/README.md`, and move `blog-router` onto it.
- Rewrite `start-writing` for post folders: slug lock through a rename PR on main, the `/studio` link, and the overrides copy.
- Add a trailer report that `learn-blog-finals` runs.

**Decision (Adam, 2026-12-29):** ship all of ST-1 now, accepting that drafting new ideas waits for ST-2 to ST-4. Finish those stories next.

## Boundaries & Constraints

**Always:**
- INV-10: the site renders only `stage: published` posts.
- AD-6 schema exactly. Both existing post files stay valid and unchanged.
- Every commit an outside agent or skill makes in `posts/` carries `Studio-Author: agent`, `Studio-Agent: <its lowercase name>` and `Studio-Post: <slug>`.
- `main` only takes PRs.
- REQ-89 reads only `git log --no-merges`.

**Never:**
- The studio code (ST-2 onward).
- `finish-writing` (ST-6).
- Moving or deleting existing files in `digital-garden/`, `blog-drafts/` or `blog-finals/` (slice 3).
- Printing or copying secrets anywhere but the new worktree.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-82 | Draft post | `stage: draft`, no `publishedAt` or `description` | Schema accepts; `description` is `''` | No error expected |
| INV-10 | Published with no date | `stage: published`, no `publishedAt` | Schema rejects | The build names `publishedAt` |
| INV-10 | Hidden post | A `draft`, `ready` or `seed` post | Not in the list, RSS or `llms.txt`; the page and `.md` route are 404 | No error expected |
| REQ-83, REQ-94 | Excerpt | `excerpt` set, or empty | List, RSS and `llms.txt` use the excerpt; an empty excerpt falls back to the description | No error expected |
| REQ-84 | Meta description | Post with both fields | Comes from `description` | Empty: the first paragraph (today's `postDescription`) |
| REQ-78 | Plant a seed | "plant this" | `posts/<slug>/seed.md` with `stage: seed`, a trailered commit, a normal auto-merge PR | Slug taken by a post folder: add to it if it's the same idea, else pick another slug |
| REQ-78 | Hand over a draft | A full post | `posts/<slug>/post.md` with `stage: draft`, a trailered commit, a normal auto-merge PR | An existing `post.md`: stop, never overwrite |
| REQ-80 | Slug lock | `/start-writing <slug>`; the shaped title gives a different slug | Rename PR on main, wait for merge, then branch `blog/<new-slug>` | The new slug exists, or the PR fails: stop and say why |
| REQ-100 | Overrides | `~/.config/adamslaker.dev/agents.json` exists | Copied to `<worktree>/.studio/agents.json` | Missing: skip silently |
| REQ-89 | Trailer report | Repo history | For each post: non-merge commits, labeled count, human-after-agent count, and totals | No commits: zeros |

</frozen-after-approval>

## Code Map

- `src/lib/posts.ts` -- `POST_STAGES`, `postSchema`, `publishedPosts()`. Zod 4.6.7: `.refine` keeps the `ZodObject`, so `content.config.ts` needs no change.
- `src/lib/blog.ts:30,36` -- `toWriting()` maps `description` to `excerpt` and calls `publishedAt.toISOString()`.
- `src/pages/blog/[slug].astro:23,33`, `[slug].md.ts:13` -- the inline stage checks, and the meta description from `writing.excerpt`.
- `rss.xml.ts`, `llms.txt.ts` -- already use `writing.excerpt`, so they need no change beyond `toWriting()`.
- `src/lib/posts.test.ts:31` -- asserts `draft` is rejected; flip it. `blog.test.ts` -- the `post()` fixture.
- `.claude/skills/blog-router/SKILL.md` -- garden and draft routes; becomes seed and draft routes into `posts/`.
- `.claude/skills/start-writing/SKILL.md` -- garden-based; uses Orca worktree creation, the `.dev.vars` copy, port pick, `npm run dev`, and the dev-bypass link.
- `.claude/skills/learn-blog-finals/SKILL.md` -- step 3 finds drafts in `blog-drafts/`; step 7 writes `.learn-summary.md`.
- `digital-garden/README.md`, `_template.md` -- the seed conventions the guide reuses.
- `scripts/check-no-studio.mjs` -- the pattern for an exported function with a CLI guard.

## Tasks & Acceptance

**Execution:**
- [x] `src/lib/posts.ts` -- AD-6 schema, plus `isPublished(entry)`, a type guard narrowing `publishedAt` to `Date`. `publishedPosts()` uses it.
- [x] `src/lib/blog.ts` -- `toWriting()` takes a published entry, with `excerpt: data.excerpt?.trim() || data.description`.
- [x] `src/pages/blog/[slug].astro`, `[slug].md.ts` -- `isPublished` replaces the inline checks. The meta description comes from `post.data.description`.
- [x] `scripts/trailer-report.mjs`, `package.json` -- `trailerReport(root)` and the `trailer-report` script, printing a Markdown table.
- [x] `posts/README.md` -- the outside agent guide: folder and slug rules, `seed.md` and `post.md` front matter, stages, trailers with a `git commit --trailer` example, and the PR rule.
- [x] `.claude/skills/blog-router/SKILL.md` -- seed and draft routes write into post folders by the guide. Both open normal auto-merge PRs. An idea that already exists in `digital-garden/` is tended there.
- [x] `.claude/skills/start-writing/SKILL.md` -- pick from post folders on `origin/main` (not published); offer the slug and rename through a PR first; create the worktree; copy `dev.vars` when present, plus `agents.json`; start dev; hand over `http://localhost:<port>/studio`, saying it arrives with ST-2. No dev-bypass, no `EMDASH_TOKEN` gate.
- [x] `.claude/skills/learn-blog-finals/SKILL.md` -- step 3 also finds the first draft in git: the oldest `Studio-Author: agent` commit of `posts/<slug>/post.md`. Step 7 appends the trailer report.
- [x] `digital-garden/README.md`, `blog-drafts/README.md` -- one line each: new ideas and drafts now go to `posts/`, see `posts/README.md`.
- [x] Tests: `posts.test.ts`, `blog.test.ts`, and `scripts/trailer-report.test.mjs` against a temp `git init` repo with trailered, untrailered and merge commits.

**Acceptance Criteria:**
- INV-10: WHEN `npm run build` runs with a `draft` post in `posts/`, `dist/` shall not contain that post's slug.
- KR-2: WHEN `npm run trailer-report` runs, the report shall show the labeled share of non-merge commits touching `posts/`.
- REQ-77: The guide shall state the folder, the files, the stage and the four trailers for a seed and for a draft.

## Design Notes

- **Human after agent:** in one post's commits, oldest first, a `human` commit whose previous commit for that post is `agent`. This matches History's "your edit" marker (REQ-56).
- **Drafts go on normal PRs:** a `stage: draft` post is hidden (INV-10), so it can merge safely. Git history keeps the untouched first draft, and that is why `learn-blog-finals` reads the first agent commit.
- **Slug rename:** `git mv`, then a trailered commit, then a PR. `gh pr checks --watch`, then confirm `state: MERGED`, then fetch.

## Verification

**Commands:**
- `npm run test:run -- src/lib scripts` -- expected: all pass.
- `npm run check` -- expected: no type errors.
- `npm run build` -- expected: succeeds, and `check-no-studio` passes.
- `npm run trailer-report` -- expected: a table covering both existing posts.

**Manual checks:**
- Read `posts/README.md`, `blog-router` and `start-writing` against each other: the same folder, files, stages and trailers.

## Plan Change Log

- 2026-12-29, implementation: the Code Map note "`content.config.ts` needs no change" was wrong. In server output mode Astro bundles every collection entry into the Worker's data chunk, so hidden posts (the `ready` post too) reached `dist/` and broke the INV-10 acceptance check. The glob loader is now wrapped by `publishedOnlyStore()` so only published posts are stored; every `post.md` is still validated. No loopback: the change is what meets the frozen AC.

## Review Triage Log

| # | Finding | Verdict | Route | Evidence |
|---|---|---|---|---|
| 1 | Trailer report counts pre-epic commits against KR-2 | medium | patch | PRD KR-2 says "since the epic landed"; the script read all history, so 0c4de53 and 3d247d8 count forever. Fixed with an `EPIC_BASE..HEAD` range |
| 2 | `humanAfterAgent` total counted once per slug | low | patch | The loop incremented totals inside the per-slug loop, against the header comment. Direct correction |
| 3 | Headline says "touching `posts/`" but README-only commits are dropped | low | patch | `if (!commit.slugs.length) continue` drops them. Reworded |
| 4 | A renamed folder keeps a dead row | low | patch | `--no-renames` puts the rename under both slugs and the old row stays. Rows now only for folders on disk |
| 5 | A seed with no title is locked without a slug offer | medium | patch | Seeds have empty `title` by design; PRD UJ-1 says `start-writing` offers a slug from the seed |
| 6 | `gh pr checks --watch` right after create can fail with "no checks reported" | medium | patch | gh exits non-zero before checks register; the skill read that as failure |
| 7 | Rename failure leaves the local branch and an open auto-merging PR | low | patch | The next `git worktree add -b` fails on the leftover branch; an open PR can still merge |
| 8 | `npm run` banner pasted into the summary | low | patch | `npm run` without `-s` prints `> ...` lines; now `node scripts/trailer-report.mjs` |
| 9 | Trailer report surfaces only when voice rules change | medium | patch | `blog-learn.yml` exits early with nothing staged; PRD says KR-2 is reported every run. Added a job summary step |
| 10 | `git log --follow` unreliable on renamed folders | maybe-false | reject | The rename is one commit in a short history; would be low at most, and the fix adds steps |
| 11 | `content.config.ts` changed against the Code Map | false | reject | No defect: the reviewer confirmed the Proxy behaves correctly against the glob loader, and the change is required for INV-10 (see Plan Change Log) |
