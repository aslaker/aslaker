---
title: 'ST-2: post list and read-only posts at /studio'
type: feature
ticket: '2'
created: '2026-12-29'
status: done
baseline_revision: 'edc3c8bf56fbc5eede91675a3d2385bf409217e3'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/epic-git-backed-writing-studio/tickets/story-post-list-and-read-only-posts.md
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Main.dc.html
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/BadgeStates.dc.html
  - plugins/writing-studio/src/server/integration.mjs
  - plugins/writing-studio/src/server/middleware.ts
  - plugins/writing-studio/src/server/files.ts
  - src/lib/posts.ts
  - posts/README.md
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Traces:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-29, REQ-79, REQ-87, REQ-101, INV-4, INV-6, INV-7 (plus REQ-09.1, the trailer half of REQ-09)

**Problem:** Post folders have no studio page. Adam can't see every post, tell which one this worktree may write, or open another post safely.

**Approach:** Serve a dev-only `/studio` page that lists every folder in `posts/`, pins this worktree's post and opens every other post read-only. It rests on a post files reader and the read side of a git port, which ST-3 to ST-6 build on.

## Boundaries & Constraints

**Always:**
- INV-4: The studio shall write only this worktree's post. The writable slug comes from the branch `blog/<SLUG_RE>` (AD-2).
- INV-6: The production build shall contain no studio code.
- INV-7: The studio shall keep every token and secret on its server.
- The studio imports the site's `postSchema`; it doesn't copy or change it.
- History stays enabled on a read-only post.
- Every author and status color has a name or an icon beside it.

**Never:**
- Change or break the old EmDash studio page and its routes (ST-6, ref 6, removes them).
- Commits, pushes, PRs, the git queue, saving, buffers, step changes, the 13-state badge, `GET /state` or the events stream (ST-3, ref 3).
- Agent turns or settings (ref 4), History contents (ref 5), Finish and Publish (ref 6).
- Any write route. No new npm dependency.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-101 | Route | `astro dev`; then `build`, `preview`, `sync` | `/studio` route added only for `dev` | `dist/` has no `/studio` page |
| REQ-01, REQ-01.1, REQ-02 | List | On `blog/b`, folders `a`, `b`, `c` | Three rows with title, slug, stage, step, source, last updated; `b` first and pinned | No error expected |
| REQ-03, REQ-29, REQ-29.1, REQ-04 | Other post | Open `a` on `blog/b` | Row says "Read-only"; editor not editable; agent buttons disabled with the badge reason as tooltip; copies `/start-writing a`; badge `Read-only · this worktree is for b`; History enabled | Clipboard refused: the command stays visible as text |
| REQ-29.2 | Not a blog branch | `main` or a detached HEAD | Every row read-only; badge `Read-only · on main, not blog/<slug>` | A detached HEAD says so in place of the branch |
| REQ-05, REQ-05.1 | Bad front matter | `stage: drafting` | Row stays, inline error names `stage`; opening shows the raw file read-only, even for this worktree's post | YAML that doesn't parse gives an error on "front matter" |
| REQ-06 | List fails | `posts/` missing or unreadable | Inline error with Retry, no rows, no stale rows | One unreadable post file is that row's error only |
| REQ-07 | Provenance | First commit `Studio-Author: agent`, `Studio-Agent: duet` | "Planted by Duet · 2 days ago" | No commits: "Not committed yet" |
| REQ-07 | Renamed folder | Duet's seed, then a `start-writing` rename commit | Still "Planted by Duet" | No error expected |
| REQ-79 | No trailers | First commit has no `Studio-Author` | "Outside studio · <git author>" (the age may follow) | No error expected |
| REQ-09.1 | Trailer step | Newest trailered commit has `Studio-Step: shape`; a Duet seed has `seed` | Shape; Seed | An unknown value is skipped for the next older one |
| REQ-08 | Stage step | seed, growing, ready, draft, published; no `Studio-Step` | Seed, Seed, Draft, Revise, Revise | Invalid stage: no step, shown as "–" |
| REQ-87 | Color | Every author chip and status dot | Has a text label or icon | No error expected |
| INV-4 | Slug guard | Any slug but the worktree's, or not on a blog branch | Throws `StudioError` 403 | ST-3's write routes use it |

</intent-contract>

## Code Map

- `plugins/writing-studio/src/server/integration.mjs` -- `writingStudioDev()`; add `injectRoute` beside `updateConfig`, dev only. Keep it free of non-`node:` imports. `integration.test.ts` calls the hook with a stub: extend it.
- `plugins/writing-studio/src/server/middleware.ts` -- `route()` near the end dispatches by path; `createStudioMiddleware({ root, query, fetch, run })` already takes a `Runner`. Reuse `sendJson`, `sameOrigin`. `slugFrom` says "garden idea": don't reuse its message.
- `plugins/writing-studio/src/server/files.ts` -- `SLUG_RE`, `StudioError`. `server/pr.ts` -- `Runner`, `defaultRun` (no shell, prompts off).
- `plugins/writing-studio/src/shared/garden.ts` -- `parseFrontMatter()` (throws without a `---` block or a YAML map), `field()`, `cleanField()`.
- `src/lib/posts.ts` -- `postSchema`, `POST_STAGES`, `PostData`. Verified: plain Node imports it, `astro/zod` included, so the middleware can use a relative import.
- `scripts/trailer-report.mjs` -- the `git log` record format and trailer parsing (last value wins) to follow. `trailer-report.test.mjs` has the temp-repo pattern.
- `vitest.config.ts` -- jsdom by default; server tests start with `// @vitest-environment node`.
- `src/styles/global.css` -- Tailwind v4 scans the whole repo, so utility classes in studio files would leak into production CSS. Don't use them.
- `src/admin/*` -- the old page, on Kumo styles. Leave it; share nothing with it.
- `.claude/skills/start-writing/SKILL.md:64`, `CLAUDE.md` -- say `/studio` hasn't shipped, or don't mention it.

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/src/shared/post.ts` -- browser-safe types (`Step`, `PostRow`, `PostView`, `ReadOnly`, `Provenance`) and pure helpers: step order and labels, stage-to-step, step from commits, read-only badge text, author display name, relative time.
- [x] `plugins/writing-studio/src/server/git.ts` -- read side of the AD-4 port over `Runner`, allowing only the read subcommands it uses: current branch (null when detached), and post history with trailers from one `git log`.
- [x] `plugins/writing-studio/src/server/post-files.ts` -- `listPosts`, `readPost`, `worktreePostOf(branch)` and the 403 slug guard.
- [x] `plugins/writing-studio/src/server/middleware.ts` -- `GET /__studio/posts` (`PostRow[]`) and `GET /__studio/posts/:slug` (`PostView`, 404 for an unknown folder).
- [x] `plugins/writing-studio/src/server/integration.mjs` -- inject `/studio` (AD-3). If `client:only` fails under the Cloudflare adapter, use the `transformIndexHtml` fallback and record it.
- [x] `plugins/writing-studio/src/app/` -- `studio.astro` (one `client:only="react"` island, `noindex`), the React app (top bar, badge with popover, list, workspace) and one plain CSS file with prefixed class names built from the DESIGN.md tokens.
- [x] Tests beside the code for every matrix row: git and post files against a real `git init` temp repo; routes through the handler; components with a stubbed `fetch`.
- [x] `CLAUDE.md`, `.claude/skills/start-writing/SKILL.md` -- say what `/studio` does now and that saving comes with ST-3.

**Acceptance Criteria:**
- REQ-101: WHILE `astro dev` runs, the studio shall render the post list at `/studio` in a browser with no console errors.
- REQ-101.1: WHEN `npm run build` completes, `dist/` shall contain no `/studio` page, and `check-no-studio` shall pass.
- REQ-01: The old studio's existing tests shall pass unchanged.

## Implementation Notes

- `injectRoute` with `client:only="react"` works under the Cloudflare adapter in `astro dev`, so the `transformIndexHtml` fallback isn't used.
- `PostView` extends `PostRow` and adds `file`, the file that `stage` and `body` come from (`post.md`, else `seed.md`).
- `provenance` carries a `kind` (agent, human, outside) beside the architecture's `author` and `at`.
- The badge for "not a blog branch" shows the literal `blog/<slug>`, as in the matrix.
- Post files that are symlinks aren't read, because their text goes to the browser (INV-7).

## Plan Change Log

## Review Triage Log

### 2026-12-29 — Review pass
- verdicts: 6 findings — high 0, medium 2, low 4, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` A blank optional field is reported as "missing" — `postSchema` rejects `point: null`, so the row is rightly an error, but the message told Adam to fill in a deletable field. "missing" is now only for title, stage and publishedAt.
  - `[medium]` `[patch]` "Newest commit" follows graph order, not date — `--topo-order` lists one side of a merge in full, so step and updated time could come from an older commit. Now `--date-order`, with a merged-branches test that fails under the old flag.
  - `[low]` `[patch]` An unreadable `notes.md`, or `seed.md` beside a `post.md`, is dropped silently — against the REQ-06 matrix row. Now that row's error; the page names the file at fault.
  - `[low]` `[patch]` Badge changes aren't announced — EXPERIENCE.md, Accessibility, asks for it. A polite live region now stays mounted through the change.
  - `[low]` `[patch]` Closing History with `H` loses keyboard focus — only Escape and Close restored it. `H` now does too.
  - `[low]` `[patch]` The unreadable `posts/` branch has no test — added (REQ-06).

## Design Notes

- **History:** one `git log --no-merges --topo-order -M --name-status` over the repo (228 commits, 0.25 s) serves every row. A commit belongs to a post when it touches `posts/<slug>/` or carries `Studio-Post: <slug>` (AD-5).
- **Renames:** `/start-writing` renames a seed's folder in its own commit. Walking newest to oldest, an `R posts/<old>/… → posts/<current>/…` entry continues the walk under `<old>`, unless `<old>` is still a folder on disk. Provenance is the oldest commit found.
- **List reads by directory entry:** a folder whose name breaks `SLUG_RE` still gets a row, with an error on "folder name". `readPost` accepts only names that `readdir` returned, which also stops path traversal.
- **Stage and title:** from `post.md` when it exists, else `seed.md`. Only `stage` is validated in `seed.md`. An untitled seed shows its seed sentence in italics. A folder with neither file is an error row.
- **Error rows:** `frontMatterError` is `{ field, message }`, shown as `stage: 'drafting' isn't a stage`.
- **Last updated:** the newest commit's date, else the newest file's modified time. Rows sort pinned first, then newest.
- **Source chip:** Duet (or the agent's name), Studio for a human commit, Outside studio. A human first commit reads "Planted by you".
- **This worktree's post:** there is no save route yet, so an editable box would lose text. It opens with a neutral `blog/<slug>` badge and a non-editable editor, with a line saying that editing arrives with saving (ST-3). Its agent buttons are disabled too, with their own reason.
- **Agent actions and History:** the rail shows the four agents as buttons, all disabled here. History is an enabled button that opens a drawer shell; ST-5 fills it.
- **Copy command:** on each read-only row, in the workspace's read-only notice, and in the badge popover (Flow C).
- **Navigation:** the open post lives in `?post=<slug>`, so reload and Back work.

## Verification

**Commands:** (start the first three at the same time in one tool call; run the build after them, because `check` and `build` both write `.astro/`)
- `npx vitest run plugins/writing-studio` -- expected: all pass, old and new.
- `npx vitest run src scripts` -- expected: all pass.
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: succeeds, `check-no-studio` passes, and no file path in `dist/` contains `studio`.

**Manual checks:**
- Run `npm run dev -- --port <free port>`. Open `/studio`: both posts are listed, every row is read-only on this branch, and a post opens read-only with its copy button. The old page at `/_emdash/admin/plugins/writing-studio/studio` and `GET /__studio/garden` still respond. Stop the server afterwards.

## Auto Run Result

Status: built

**Summary:** Under `astro dev`, `/studio` lists every folder in `posts/`, pins this worktree's post and opens posts read-only, with step, source and provenance read from git trailers. No operator actions are owed.

**Files changed:**
- `plugins/writing-studio/src/shared/post.ts` (+ test) -- types and pure rules for steps, badge text, labels and ages
- `plugins/writing-studio/src/server/git.ts` -- read side of the git port, three read commands allowed
- `plugins/writing-studio/src/server/post-files.ts` (+ test) -- list, single post, slug guard (403)
- `plugins/writing-studio/src/server/middleware.ts` -- `GET /__studio/posts` and `GET /__studio/posts/:slug`
- `plugins/writing-studio/src/server/integration.mjs` (+ test) -- injects `/studio` for `dev` only
- `plugins/writing-studio/src/server/files.ts` -- exports `section()`
- `plugins/writing-studio/src/app/` (+ test) -- the page, its components and `studio.css`
- `CLAUDE.md`, `.claude/skills/start-writing/SKILL.md` -- what `/studio` does now

**Review findings:** 6 patched (2 medium, 4 low), 0 deferred, 0 rejected.

**Follow-up review:** false. Two medium entries were patched, but both fixes have tests that cover them and no specific unverified risk is left to name.

**Verification:**
- `npx vitest run plugins/writing-studio`: 375 passed. `npx vitest run src scripts`: 495 passed.
- `npm run check`: 0 errors. `npm run build`: passes, `check-no-studio` clean, no `studio` path in `dist/`.
- Live dev server: `/studio` and a read-only post render in Chrome; `/__studio/garden` answers 200 and the old admin page redirects to setup or login (302) without a session. The implementer opened the old page signed in, before the review patches.
- The reader, run on a throwaway clone on `blog/attention-is-the-currency-now`, pins that post as writable and marks the other `wrong-post`.
- Chrome logs two "Access to storage is not allowed" exceptions on `/studio`. The same two appear on the script-free JSON at `/__studio/posts`, so they come from the browser, not the studio.

**Residual risks:**
- The pinned post was seen in a browser only with stubbed data, not on a real `blog/` branch.
- This worktree's post isn't editable until ST-3 adds saving.
- The badge is hidden when the list is empty or fails to load, because the branch arrives with the rows. ST-3's `GET /state` closes that.
