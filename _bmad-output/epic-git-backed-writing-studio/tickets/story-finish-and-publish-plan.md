---
title: 'ST-6: Finish and Publish'
type: feature
ticket: '6'
created: '2026-12-30'
status: done
baseline_revision: '0729f1404740f391583a4d3a1866e3735079354f'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/epic-git-backed-writing-studio/tickets/story-finish-and-publish.md
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Finish.dc.html
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Publish.dc.html
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Main.dc.html
  - plugins/writing-studio/src/index.mjs
  - plugins/writing-studio/src/server/handoff.ts
  - astro.config.mjs
  - src/lib/blog-images.ts
  - wrangler.jsonc
  - .claude/skills/finish-writing/SKILL.md
  - .github/workflows/auto-merge.yml
warnings: [oversized]
deferred:
  - summary: >-
      CLAUDE.md's line about posts/<slug>/post.md lists the stages without `draft`, and leaves out the `point` and `audience` fields.
    evidence: |-
      POST_STAGES in src/lib/posts.ts has `draft` since ST-1, and postSchema has `point` and `audience`. The fix edits an agent-context file, so this build leaves it.
    location: >-
      CLAUDE.md, Key Files, the posts/<slug>/post.md bullet
    severity: low
---

<intent-contract>

## Intent

**Traces:** REQ-11, REQ-61, REQ-62, REQ-63, REQ-64, REQ-65, REQ-66, REQ-67, REQ-68, REQ-69, REQ-70, REQ-71, REQ-72, REQ-73, REQ-74, REQ-88, REQ-90, REQ-91, REQ-92, REQ-93, REQ-102, INV-1, INV-2, INV-5, INV-6, INV-7, INV-10, OKR-1

**Problem:** `/studio` ends at Revise: Finish and Publish are empty steps behind a placeholder gate, so no post can go live from it, and the old EmDash studio page with its hand-off still ships beside it.

**Approach:** Finish edits the title, description, excerpt, tags, hero and alt text, with Clio's suggestions, an R2 upload through the server and a preflight that blocks only on a fail. Publish makes one `Publish <slug>` commit, pushes, and marks the PR ready, shown as five progress rows that can be retried. Then the old page, hand-off, garden and session code goes.

## Boundaries & Constraints

**Always:**
- INV-1: IF a studio commit would include a path outside this worktree's post folder, THEN the studio shall refuse the commit.
- INV-2: The studio shall add `Studio-Author` and `Studio-Step` trailers to every studio commit.
- INV-5: The studio shall never amend, reset or force-push a commit.
- INV-6: The production build shall contain no studio code.
- INV-7: The studio shall keep every token and secret on its server. No wrangler output reaches the page except a cleaned, one-line reason; `whoami`'s output (it has an email) never does.
- INV-10: The site shall render only posts with `stage: published`.
- INV-3 (epic): "Suggest with Clio" is an agent action, so unsaved edits are committed as human before Clio runs, through the existing gate.
- The agent lockdown (`lockedOptions`, `readGate`, deny rules) keeps its behavior, and its tests stay or are ported before old code goes.
- A failure, a stop or a cancel never loses what Adam typed.

**Never:**
- `gh pr merge`, or any change to `auto-merge.yml`, `heroUrl()`, `src/lib/posts.ts`'s schema or the EmDash media route (slice 3).
- The studio writing `src/data/tags.json`; only `finish-writing` does.
- `codexLaunch`, the proof, or spawning `codex` (ref 7).
- Inline images in the editor: no requirement of this ticket names them, and the site can't render a bare R2 key in a body.
- Removing EmDash itself, its config, admin, worker or cron (slice 3).
- GitHub, a real model, the real bucket or the network from an automated test.
- Publishing a real post.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-61, REQ-62, REQ-62.1 | Suggest | Click on title, description or excerpt | Clio's text (up to 3 titles) below the field, with her chip and setting; Accept fills the field, Dismiss removes it; neither commits | Bad setting, failure, timeout, or a reply with no usable proposal: said on that field, with Retry. Stop works |
| INV-3 | Suggest with unsaved edits | A typed description | `Save <slug> before clio`, human, lands first | Stale base: 409, conflict prompt, nothing sent |
| REQ-54.2 | Notice | Hover or focus "Suggest with Clio" | "Sends this post to Anthropic with your Claude Code login", with the setting | Settings not loaded: disabled |
| REQ-63 | Description | 161 characters | Warning beside the field; 160: none | No error expected |
| REQ-64, REQ-64.1, REQ-64.2 | Excerpt | Empty, then filled, then over 160 | Preview (reading time, title, text cut at 2 lines) shows the description, then the excerpt; empty says "Empty. The blog list shows the description"; over 160 says "The blog list may cut it off." | No error expected |
| REQ-65, REQ-65.1, REQ-66 | Tags | List has `ai`; `ai` and `agents` entered; list file missing | `ai` offered and solid; `agents` marked "new"; missing: every tag is new and the field says "No tag list yet: every tag is new" | A list that isn't an array of strings: an error naming the file, and tags still work as new |
| REQ-93 | New tag | Post with `agents`, not listed | `finish-writing` adds it to `src/data/tags.json` in a commit that touches nothing in `posts/` | File missing: it's created |
| REQ-67, REQ-67.1, INV-7 | Upload | A PNG | `wrangler r2 object put adamslaker-dev-media/blog/<slug>/<12 hex>-<name>.png --file <tmp> --content-type image/png --remote`, no shell, through the guard; the answer is `{key}` only; the temp file is gone | wrangler fails: "Upload failed: <reason>" and Retry; hero unchanged. Another worktree's slug: 403 |
| REQ-68 | Limits | A GIF, also one named `.png`; a 24 MB JPEG | Type error naming JPEG, PNG and WebP and the limit; "Too large (24 MB, limit 20 MB)"; wrangler never runs | Server refuses too when the page didn't |
| REQ-69, REQ-71 | Undersized | 1600×900 PNG | Upload goes on; a warning with the size and a preview of the crop; focus on alt text when done | A file that doesn't decode: refused, nothing sent |
| REQ-70 | Not logged in | `wrangler whoami` reports no login | "Image upload isn't set up: run `npx wrangler login`"; no put | wrangler unreachable for another reason: that reason |
| REQ-12.3, REQ-67.2 | Running upload | In progress, then Cancel | Forward button disabled with the reason; other fields editable; Cancel stops wrangler, hero field and alt text unchanged | Tab closed: counts as Cancel |
| REQ-72, REQ-72.1, REQ-72.2, REQ-90 | Preflight | Each row's fixtures; empty title | The result EXPERIENCE.md's table gives; a fail blocks "Move to Publish →" and the server's step route (409); warns don't | Check itself fails: shown, with Retry |
| REQ-91, REQ-92 | Links | Local link to a missing or unpublished post; 404; 410; host that doesn't resolve; status 999; timeout | Fail, fail, fail, fail, warn, warn, each naming the link | This laptop is offline: warn, not fail. A private or loopback address: never requested, warn |
| REQ-11 | Finish → Publish | Edited fields; none; also with no open PR | One commit with the fields, no push, no PR; with nothing to save, no commit | A preflight fail: 409, nothing committed |
| REQ-73, REQ-73.2, REQ-73.3, REQ-88, OKR-1 | Publish | Confirm | One commit `Publish <slug>`: `stage: published`, `publishedAt` now, `Studio-Author: human`, `Studio-Step: publish`, `Studio-Post`; then a push; then `gh pr ready <n>` | Preflight fails by now: "Not ready to publish", the failing rows, "Back to Finish"; nothing committed |
| REQ-73.1 | Again | `stage: published` already, with an edit | `publishedAt` byte-identical, `updatedAt` now | No error expected |
| REQ-73.3 | No open PR | Earlier PR merged, or never opened | A draft PR is opened, then marked ready | gh not logged in: the row says so and names `gh auth login` |
| REQ-73.4 | Progress | During, and after a reload or server restart | Commit, Push, Mark ready, Waiting for checks, Merged: pending, running, done or failed, taken from git and GitHub | A failed check: named on its row |
| REQ-74, REQ-74.1 | Retry | `gh pr ready` fails, then works | The reason and Retry on that row; Retry makes no second commit and no second push | Push fails: same, and the badge says so |
| REQ-102, REQ-102.1 to REQ-102.3 | Old studio | After removal | No `src/admin/`, plugin descriptor, `writingStudioPlugin`, `handoff.ts`, garden or session route; CLAUDE.md, finish-writing and start-writing name none of them; `npm run build` passes | No error expected |
| INV-10 | Hidden | `stage: draft` on main | Not rendered | Existing site test |

</intent-contract>

## Code Map

Under `plugins/writing-studio/src/` unless noted.

- `server/git.ts` -- `RULES` and `refusal()`: a command is 2 words for gh, else 1; wrangler needs 3 (`r2 object put`) and 1. `guardedRun()` accepts git and gh only. `REWRITES` and the `commit`/`push` rules stay. `lookup()`, `remember()`, `ensureDraftPr()`, `hasNewCommits()`.
- `server/pr.ts` -- `Runner`, `RunResult`, `defaultRun` (no shell, 120 s) are used everywhere; the rest is hand-off.
- `server/saver.ts` -- `changeNow()` and `record()` are the only commit path; `raiseStage()`; `step()` always ends in `pushAfter("step")`; `publish()`, `run()` and `wanted` do push plus PR and feed the badge; `sameText()` decides whether the buffer is saved and compares only Shape's fields.
- `server/middleware.ts` -- half of it is garden, session and hand-off routes. `streamOn()`, `editsFrom()`, `write()`, `agents()`, `MAX_BODY` 1 MB.
- `server/agents/` -- `cards.ts` `ask()` is the pattern for one gated agent run over SSE; `slots.ts`; `roles.ts` (`turnPrompt`, `MATERIAL`, `block`). `roles.ts` and `claude.ts` import from `agent.ts`.
- `server/post-files.ts` -- `readPost()`; `postHistory` in `git.ts` gives a post's commits, newest first.
- `shared/post.ts` -- `unmetGate("finish")` always fails with the ST-6 placeholder; `GATES`. `shared/shape.ts` -- `fieldsOf`, `withFields`.
- `shared/garden.ts` -- `setFrontMatterField()` sets one scalar; it can't delete a field or write a list, and it doesn't treat unindented `- item` lines under a key as the field's. `takeProposal()`.
- `shared/agents.ts` -- `agentsOf("finish")` is `[]` and stays so; `sendNotice`, `settingText`.
- `app/editing.ts` -- `fields`/`sentFields` hold Shape's three fields through dirty, buffer, restore and conflict. `app/useEditing.ts` -- `setField`, `withEdits`. An emptied title never reaches post.md, so only the page knows (`gateOf` in `Workspace.tsx`).
- `app/Workspace.tsx` -- `EditPost` (keyed by step) shows the editor in every step; `StepFooter`, `moveNote`; `AgentRail` beside it. `app/ShapeCard.tsx`, `app/Revise.tsx` -- field, proposal and tooltip patterns. `app/parts.tsx` -- `Chip`, `Setting`, `Coded`, `CopyCommand`, `When`.
- `src/lib/posts.ts` `heroUrl()`, `src/lib/blog-images.ts` sizes, `src/lib/blog.ts` `readingTime`, `src/components/sections/blog/BlogPostCard.tsx` (the list's look) -- read, don't change.
- `server/git-fixtures.ts` -- real git plus a `gh` stub without `pr ready` and `pr view`. `server/agents/agent-fixtures.ts` -- SDK stub.
- Old studio only: `src/admin/`, `src/index.mjs`, `server/handoff.ts`, `openDraftPr`; in `files.ts` everything but `SLUG_RE`, `StudioError`, `section` and `readDevVar` (the architecture keeps it); in `agent.ts` `AGENTS`, `agentOptions`, `agentPrompt`, `shapingPrompt`, `SHAPING_ROLES`, the EmDash tools and gate; in `types.ts`, `garden.ts` and `draft.ts` what only those use.
- Checked: `wrangler whoami` exits 0 when logged out; `wrangler whoami --json` exits non-zero. `bin/wrangler.js` passes SIGTERM on to its child. wrangler is only in `node_modules/.bin`.
- Checked in EmDash's source: `/_emdash/api/media/file/<key>` reads the bucket directly and needs no D1 row, except for `transfers/` and backup keys. The live upload confirms it.

## Tasks & Acceptance

**Execution:**
- [x] `server/pr.ts` → `server/exec.ts` -- keep only `Runner`, `RunResult`, `defaultRun`; add an abort signal and `<cwd>/node_modules/.bin` on `PATH` -- cancel, and finding wrangler.
- [x] `server/git.ts` (+ test, fixtures) -- `gh pr ready <n>`, `gh pr view <n> --json …`, `wrangler whoami --json`, `wrangler r2 object put`, each with exact options and operands; port methods to mark ready and to view a PR.
- [x] `shared/garden.ts` → `shared/front-matter.ts` (+ test) -- set a list, delete a field; every write is read back and refused when another field changed.
- [x] `shared/finish.ts`, `shared/preflight.ts`, `shared/image.ts`, `shared/post.ts` (+ tests) -- Finish fields in files, the preflight rows and the gate, image type, size and name rules; pure, used by page and server.
- [x] `server/links.ts`, `server/upload.ts`, `server/tags.ts` (+ tests) -- link checks with an injected fetch and DNS, the R2 upload, the tag list.
- [x] `server/saver.ts`, `server/publish.ts` (+ tests on real git) -- Finish → Publish without a push; the publish commit; the five rows and retry.
- [x] `server/agents/suggest.ts`, `roles.ts`, `slots.ts` (+ tests) -- Clio's field suggestions.
- [x] `server/middleware.ts` (+ test) -- the routes below; the old ones go.
- [x] `app/` (+ tests) -- `Finish.tsx`, `Publish.tsx`, their hooks, `editing.ts` and `useEditing.ts` for the new fields, `Workspace.tsx`, `studio.css`.
- [x] Old studio -- delete what the Code Map lists, its tests and fixtures; `astro.config.mjs`, plugin `package.json` (no `.` or `./admin` export, no peer dependencies; the name stays, `check-no-studio` looks for it), `package-lock.json`, `.dev.vars.example` (`EMDASH_TOKEN`, `EMDASH_URL`).
- [x] `src/old-studio.test.ts` in the plugin -- searches the repo for what REQ-102 to REQ-102.3 say is gone.
- [x] Docs -- `CLAUDE.md`; `finish-writing` (rewritten: the studio's PR, new tags, code fixes, stopping the dev server); `start-writing` line 64; `posts/README.md` (`heroAlt: ""` is decorative, missing is not written yet); both server ADRs and `adr-dev-only-registration.md`; a "replaced by" line on top of `docs/plans/2026-12-15-writing-studio.md`.

**Acceptance Criteria:**
- REQ-73: In one test through the HTTP routes, a drafted post shall fill Finish, upload a hero with a `Runner` stub, pass the preflight and publish, with one `Publish <slug>` commit, one push of it and `gh pr ready <n>`.
- REQ-32: WHEN Finish sets, clears or deletes a field, every other byte of `post.md` shall stay as it was, also with CRLF and with tags as a block list.
- REQ-16: Unsaved Finish fields shall survive a reload, and a change on disk shall raise the conflict prompt as Shape's fields do.
- REQ-85: Every Finish and Publish action, the tag list included, shall work from the keyboard.
- REQ-86: Suggestions, upload results and publish rows shall be announced once, politely.
- REQ-87: Every preflight and progress state shall have a word, not only a color.
- INV-7: No response, event or log line shall contain a credential, an account email or a temp path.
- REQ-01: Existing `/studio` tests shall pass; one may change only for the ST-6 placeholder, the empty Finish and Publish steps or a renamed module.

## Implementation Notes

- **Live upload (2026-12-30):** a 143-byte PNG went through `POST /__studio/upload` to the real bucket in 4.5 s, from a throwaway repo on `blog/studio-upload-check`. The answer was `{key}` only. The test object was deleted afterwards.
- **The architecture's open question, answered:** yes, EmDash's media route serves a key that isn't in D1. `GET https://adamslaker.dev/_emdash/api/media/file/blog/studio-upload-check/cd080963fe4f-upload-check.png` gave 200, `image/png` and the same bytes, and `/cdn-cgi/image/…` resized it. A hero uploaded by the studio shows on the live site without waiting for slice 3.
- **Publish doesn't ask for the recorded step:** a step change with nothing to save counts only while HEAD stays where it is (AD-5), and a `finish-writing` commit for new tags moves HEAD. That blocked a publish in the manual run. The publish checks what the post needs instead: text in `post.md` and a preflight without fails.
- **Manual run (throwaway clone, local bare remote, `gh` and `wrangler` stubs, headless Chrome):** a made-up post from Finish to Merged, with one real Clio suggestion, a stubbed upload, a failed "Mark ready" and its Retry, and screenshots at 1440 and 1024 px. `finish-writing`'s tag steps made a commit that touches only `src/data/tags.json`.
- **`git.test.ts`** asserted that `gh pr ready` is refused; this ticket allows it, so that line changed.
- **When a publish counts as merged:** its commit is on `origin/main`, or in the merged PR's head. When that head isn't known here (GitHub's "Update branch"), it counts only if nothing is unpushed and neither the commit nor the last push is later than the merge.
- **Real `gh`, read-only:** `pr list` and `pr view` accept every field the studio asks for. The auto-merge workflow is itself a check on the PR, so when it fails, the "Waiting for checks" row names it.
- **Inline images** in the editor (EXPERIENCE.md) aren't built: no requirement of any ticket names them, and the site can't render a bare R2 key in a body.

## Plan Change Log

## Review Triage Log

### 2026-12-30 — Review pass
- verdicts: 50 findings — high 0, medium 10, low 28, false 12, maybe-false 0
- findings:
  - Blind Hunter
  - `[false]` `[reject]` Retry on a failed "Waiting for checks" row does nothing — it asks GitHub again at once, which is what shows a rerun that passed; REQ-74 wants Retry on every failed row.
  - `[false]` `[reject]` "Auto-merge is on" is never checked, so a failed `auto-merge.yml` polls forever — that workflow is itself a check on the PR (`enable-auto-merge`, seen with real `gh`), so its failure is named on the row.
  - `[medium]` `[patch]` A Retry that worked can show as failed from a cached GitHub answer — the cached answer is dropped again before the final read; test added.
  - `[low]` `[reject]` The link checker can still reach a private address through DNS rebinding — real, but it takes a planted link plus a hostile DNS server and gets a bare GET; pinning the address means replacing `fetch`. Kept as a residual risk.
  - `[low]` `[reject]` Heroes keep their metadata, such as a photo's GPS position — real for a phone photo; heroes are made at 2400×1260, a camera photo gets the size warning, and stripping means re-encoding. Kept as a residual risk.
  - `[low]` `[reject]` Replaced, removed or canceled heroes stay public — the field says an image is public once uploaded; deleting from the bucket isn't asked for, and the guard doesn't allow it.
  - `[low]` `[reject]` The TODO row blocks posts that show `TODO` in code — EXPERIENCE.md's table says `TODO` or `[ ]` in `post.md`, and REQ-72 binds it.
  - `[low]` `[reject]` A dead example link blocks publishing — that's REQ-91; an address in code isn't checked.
  - `[false]` `[reject]` `node_modules/.bin` now comes before the real `git` and `gh` — `npm run dev` already puts it first on `PATH`.
  - `[low]` `[reject]` `src/lib/posts.ts` still says a missing `heroAlt` is decorative — true for what the site renders; only the studio's preflight is stricter, and `posts/README.md` explains it.
  - `[false]` `[reject]` No tag list ships — REQ-66 defines that case, only `finish-writing` may write the file, and both existing posts have no tags.
  - `[low]` `[reject]` `readDevVar` has no caller — the architecture's module table keeps it, and ticket 7's proof has to read `.dev.vars`.
  - `[low]` `[defer]` CLAUDE.md's `post.md` line lacks the `draft` stage — older than this change, and the fix edits an agent-context file.
  - `[low]` `[patch]` A failed Stop can leave a suggestion on "Reading the post…" — Stop now changes only a field that's still being asked, and keeps its setting; test added.
  - Edge Case Hunter
  - `[medium]` `[patch]` A cached "draft" answer shows a successful publish as failed — same defect and fix as the Blind Hunter's third.
  - `[medium]` `[patch]` A merged post opened in a new or updated worktree shows a failed publish — one rule now says when a publish has merged (see Implementation Notes), checked before the push row; three tests, and one for a second publish after "Update branch".
  - `[low]` `[reject]` Right after a push to a ready PR, the last commit's checks can show — for seconds; the next poll corrects it, also after a failed check.
  - `[medium]` `[patch]` A PR that conflicts with main waits forever — two branches that both add tags can cause it; `mergeable` is asked too, and the row fails with what to do; test added. The missing auto-merge half is false, as above.
  - `[low]` `[reject]` A queued rerun without a start time counts as older than the finished run — only until it starts; polling goes on.
  - `[false]` `[reject]` Retry on failed checks reruns nothing — see the Blind Hunter's first.
  - `[low]` `[reject]` DNS rebinding — see above.
  - `[low]` `[reject]` A link to the post itself through `http://` or `www.` gets a 404 — an odd way to write a self link, and the row names it.
  - `[low]` `[reject]` Stop clicked before the server has the request is lost — a window of milliseconds; the suggestion can be dismissed.
  - `[low]` `[patch]` A Stop that fails after the end — same as the Blind Hunter's last.
  - `[low]` `[reject]` The reason for a refused publish goes away on window focus — the failing rows stay, and another click gives it again.
  - `[low]` `[reject]` A typed tag that wasn't entered is lost with the step change — EXPERIENCE.md adds a tag on Enter or a click; the text stays in the field until then.
  - `[low]` `[reject]` A field the front matter can't take is left out silently in Shape — it takes YAML anchors in hand-written front matter.
  - `[low]` `[patch]` A failed temp write sends the temp path out — answered with a reason without the path; test added.
  - Verification Gap Reviewer
  - `[medium]` `[patch]` Nothing tested an uncommitted edit after a publish — test added.
  - `[medium]` `[patch]` Nothing tested that a buffer with a newer Finish field stays — tests added for description, tags and alt text.
  - `[medium]` `[patch]` `publishedSlugs()` was untested through the preflight — test added, with the linked post as a draft and published.
  - `[medium]` `[patch]` Nothing ran the real runner on a command in `node_modules/.bin` — `exec.test.ts` added.
  - `[medium]` `[patch]` Nothing showed that Cancel ends a real process — in `exec.test.ts`.
  - `[low]` `[patch]` Uploading the same hero again could erase its alt text untested — test added.
  - `[medium]` `[patch]` Dropping an image was untested — test added.
  - `[low]` `[reject]` `files.test.ts` tests an unused `readDevVar` — see above.
  - `[low]` `[reject]` Finish → Publish commits carry `Studio-Step: publish` too, so counting OKR-1 by trailer alone can count too much — AD-5 puts the new step in that commit, and OKR-1 counts posts by their publish commit, `Publish <slug>`.
  - Intent Alignment Auditor
  - `[false]` `[reject]` OKR-1 is proven only on stubs — the ticket makes Adam's first real publish that check.
  - `[false]` `[reject]` The live upload shows only in the plan — that's where the ticket wants it recorded.
  - `[low]` `[reject]` No automated test joins page and server — the manual run in Chrome did.
  - `[low]` `[reject]` The 2-line cut is CSS and not measured — the implementer looked at it in the manual run in Chrome.
  - `[low]` `[reject]` The crop preview is CSS, with stubbed dimensions in the test — jsdom has no image decoding; same manual run.
  - `[false]` `[reject]` The upload blocks Publish only on the page — REQ-12.3 asks for a disabled button.
  - `[false]` `[reject]` No route test for an empty title — an emptied title never reaches `post.md`, so the page is where it can happen.
  - `[low]` `[reject]` `GET /tags` is tested only with a list — the other cases are tested on `readTags()`, which the route returns as it is.
  - `[false]` `[reject]` The tag dry run is only claimed in the plan — the ticket's check is a review plus a dry run, and both were done.
  - `[false]` `[reject]` The build isn't in the patch — it's run here, below.
  - `[low]` `[reject]` The docs are tested by banned phrases, not for being right — read during this review.
  - `[false]` `[reject]` INV-10 relies on an existing test — so says the ticket.
  - `[low]` `[reject]` EXPERIENCE.md's inline images aren't built — see Implementation Notes.

### 2026-12-30 — Review pass (follow-up)
- verdicts: 47 findings — high 0, medium 6, low 26, false 15, maybe-false 0
- findings:
  - Blind Hunter
  - `[low]` `[reject]` The link checker can reach a private address through DNS rebinding — carried: a planted link plus a hostile DNS server gets a bare GET; pinning means replacing `fetch`. Kept as a residual risk.
  - `[low]` `[reject]` The private IPv6 ranges leave out 6to4, Teredo and local-use NAT64 — real, but none leads to this laptop itself, and a private host is reached only through a gateway that translates them; it needs more ranges for a case nobody meets.
  - `[low]` `[reject]` The TODO row blocks posts that show `TODO` in code — carried: EXPERIENCE.md's table says `TODO` or `[ ]` in `post.md`.
  - `[false]` `[reject]` Retry on a failed checks row does nothing useful — carried: it asks GitHub again at once, and REQ-74 wants Retry on every failed row.
  - `[false]` `[reject]` An optional check that fails shows as a failed publish — the ruleset requires `build-test` and `sync-readme`; the only other check a blog PR gets is `enable-auto-merge`, and when that fails the PR really doesn't merge. A merged PR shows as merged whatever its checks say.
  - `[low]` `[reject]` A queued rerun without a start time loses to the finished run — carried: only until it starts; polling goes on.
  - `[low]` `[reject]` A publish repeated after failed checks sets `updatedAt` on a post that was never live — real, and shows only as an "Updated" date; the matrix defines "again" as `stage: published` in the file, and asking whether it reached main adds a branch.
  - `[low]` `[reject]` A dropped connection during Publish leaves the page out of date — real when the dev server goes away mid-publish; the page reads the progress again on focus, and another click goes on from git's state without a second commit.
  - `[false]` `[reject]` The guard doesn't check which file wrangler uploads — `upload.ts` is the only caller and always gives its own temp file; the harm needs a later bug.
  - `[false]` `[reject]` `node_modules/.bin` comes before the real `git` and `gh` — carried: `npm run dev` already puts it first on `PATH`.
  - `[low]` `[reject]` Uploaded photos keep their metadata — carried: stripping means re-encoding. Kept as a residual risk.
  - `[low]` `[reject]` Replaced, removed and canceled heroes stay public — carried: the field says an image is public once uploaded, and deleting isn't asked for.
  - `[low]` `[reject]` The preflight doesn't check that the hero exists — real for a key typed or deleted by hand; the studio only writes keys it uploaded, Finish shows the picture, and EXPERIENCE.md's table (REQ-72) has no such row.
  - `[low]` `[reject]` A step back doesn't wait for a running upload — the upload he chose ends as an unsaved edit, and Finish shows the new hero with its missing alt text when he returns; REQ-12.3 names only the forward button.
  - `[false]` `[reject]` The server's tag-list row hides that the list is broken — the page takes only the Links row from the server; its own field names the broken file, as the matrix asks, and the row is a warning.
  - `[false]` `[reject]` Preflight, `start-writing` and `finish-writing` disagree on when to add tags — both orders work: `finish-writing` handles a draft, a ready and a merged PR.
  - `[low]` `[defer]` CLAUDE.md's `post.md` line lacks `draft`, and `posts.ts` still calls a missing `heroAlt` decorative — carried: the first is deferred already; the second is true for what the site renders.
  - Edge Case Hunter
  - `[medium]` `[patch]` A failed publish commit makes the page drop unsaved edits — verified: the failure is a 200 row, `withEdits` then counted the edits as committed, took the disk's text and cleared the buffer. It takes unsaved edits in Publish and a failing commit, such as a hook or signing. `usePublish` now throws inside `withEdits` when the commit row failed, and still shows the row; test added, which fails without the fix.
  - `[low]` `[reject]` DNS rebinding — carried: see the Blind Hunter's first.
  - `[low]` `[patch]` `heroAlt` of only blanks in the file counts as decorative — verified; `postFields` now reads it as not written, as `cleaned()` already did for typed text; test added, which fails without the fix.
  - `[low]` `[reject]` Stop clicked before the server has the request is lost — carried: a window of milliseconds; the suggestion can be dismissed once it ends.
  - `[low]` `[reject]` A progress poll that fails during a publish leaves its error beside good rows — real, but the next poll or focus clears it, and the poll goes to a server on this laptop.
  - `[low]` `[reject]` A temp folder that can't be removed makes a good upload a 500 — `rm` with `force` on a folder this process just made; nothing shows it can fail, and Retry gives the same key.
  - `[low]` `[reject]` `readDevVar` has no caller — carried: the architecture's module table keeps it for ticket 7.
  - `[low]` `[reject]` That same failure would send the temp path out — same unreached failure as two rows up.
  - `[low]` `[reject]` A refused Retry announces the old failure again — real; the row did go back to failed, and the refusal is an alert of its own. A repeated line for a click he just made isn't worth a branch.
  - Verification Gap Reviewer
  - `[medium]` `[patch]` Nothing tested that Clio's gate commit is pushed to a draft PR — `suggest.test.ts` now expects one push and one `gh pr create`.
  - `[medium]` `[patch]` Nothing tested that the tag list is read again on return to the tab — test added.
  - `[medium]` `[patch]` Nothing tested that the Links row follows the file, or that a late answer is ignored — one test added for both.
  - `[medium]` `[patch]` Publish's plan was tested only for a first publish with a draft PR — four cases added: published, ready PR, no PR, merged PR.
  - `[medium]` `[patch]` Nothing tested a Publish click that sends nothing because the file changed — test added.
  - `[low]` `[reject]` Shape leaves out a field the front matter can't take without saying so — carried: it takes YAML anchors in hand-written front matter.
  - `[low]` `[reject]` A refused field doesn't count as unsaved, so closing the tab doesn't warn — needs the same YAML anchors; Finish says the text stays only in this tab.
  - Intent Alignment Auditor
  - `[low]` `[reject]` No automated test joins the page and its server — carried: the manual run in Chrome did.
  - `[false]` `[reject]` The page's suggestion test uses hand-written events, not the SDK stub — the SDK stub runs behind the real route in `suggest.test.ts`, and both sides share the `SuggestEvent` type.
  - `[false]` `[reject]` OKR-1 is shown only on stubs — carried: the ticket makes Adam's first real publish that check.
  - `[false]` `[reject]` The live upload shows only in the plan — carried: that's where the ticket wants it.
  - `[false]` `[reject]` The server never sees an empty title — carried: an emptied title never reaches `post.md`.
  - `[low]` `[reject]` A link to a site page that isn't deployed yet fails — REQ-91 says a 404 fails, and a writing worktree has one post and no new pages; the row names the link.
  - `[low]` `[reject]` The 2-line cut and the crop are CSS and not measured — carried: looked at in the manual run.
  - `[false]` `[reject]` The send notice is tested as the button's description, not by hovering — the notice is that described element, so its text is what a hover shows.
  - `[low]` `[reject]` `GET /tags` is tested only with a list — carried: the other cases are tested on `readTags()`.
  - `[false]` `[reject]` The tag dry run is only claimed in the plan — carried: the ticket's check is a review plus a dry run.
  - `[false]` `[reject]` The build isn't in the diff — carried: run again here.
  - `[false]` `[reject]` INV-10 relies on an existing test — carried: so says the ticket.
  - `[low]` `[reject]` Finish → Publish carries `Studio-Step: publish` too — carried: AD-5 puts the new step in that commit; the publish is told by its subject.
  - `[false]` `[reject]` Other `whoami` failures don't say the upload isn't set up — REQ-70 is about not being logged in, and the matrix gives other failures their own reason.

## Design Notes

**Routes** under `/__studio`: `POST /posts/:slug/suggest` `{base, files, field}` (SSE; `/stop` stops it, closing counts as Stop). `GET /tags` → `{tags: string[] | null, error?}`; null: no list. `GET /posts/:slug/preflight[?fresh=1]` → `{contentHash, rows}`. `POST /upload?slug=&name=`, raw body → `{key}`. `POST /posts/:slug/publish` `{base, files}` → `{sha?, view, state, rows}`. `GET /posts/:slug/publish/progress` → `{rows}`, empty when the post's newest commit isn't its publish.

**Fields.** Finish's fields join Shape's in `Editing.fields`, `sentFields`, `restoreBuffer`, `receiveView` and `sameText`, so there's one mechanism. Alt text has three states: a text, `heroAlt: ""` (decorative) and no line (not written yet, a preflight fail). Emptied description, excerpt, alt text, tags or a removed hero delete the line: the schema refuses `hero: ""` and nulls. Removing or replacing the hero deletes `heroAlt`. Tags are written as a flow list, `tags: [ai, agents]`, and only when they changed.

**Tags.** Trimmed, inner blanks collapsed, lowercased, unless the list has the term in another case: then the list's. No duplicates. Combobox keys and roles as in the mockup and EXPERIENCE.md.

**Preflight.** `preflightRows()` is pure. The page runs it on the fields as typed, so rows change while he types, and takes only the Links row from the server; `Move to Publish →` waits while links are being checked. The server runs all rows before the step (link checks outside the git queue, the pure rows again inside it) and before a publish commit. "No TODOs" is `TODO` or `[ ]` anywhere in post.md. Lengths are over 160, not at 160.

**Links.** Take them from the body with a Markdown parser that's already a dependency (`markdownLanguage` from `@codemirror/lang-markdown`): links, images, autolinks, reference definitions, `href` and `src` in HTML, nothing in code. Skip `#…`, `mailto:` and `tel:`. Resolve against `https://adamslaker.dev/blog/<slug>`. On the site's own origin, the post itself and any post that's published in this worktree pass; everything else is asked of the live site. GET, body unread, 10 s, 6 at a time, a neutral User-Agent. Follow redirects by hand, up to 5. Before every hop, look the host up and refuse any private, loopback or link-local address, because an outside agent can plant a link and a GET to this dev server can do things. 404, 410 or no such host: fail. 2xx: pass. Anything else: warn. When a host isn't found, look up `adamslaker.dev` too; if that fails as well, this laptop is offline: warn. Keep passes for 5 minutes and the rest for 1; `fresh` skips that.

**Upload.** The page checks type and size first and reads the dimensions with `createImageBitmap`; the server checks again, the type from the file's first bytes and not its name or header. Then slug (403), `whoami --json`, put. The bucket is a constant, with a test against `wrangler.jsonc`. 1.91:1 means 1.89 to 1.93. The bar is indeterminate: wrangler reports no progress. A new hero shows from the local file, later from `heroUrl(key)`. Say once that an upload is public at once.

**Suggest.** One field at a time, in the post's slot (`suggest`), 3 minutes. The reply is a reason of at most 40 words and one `<proposal>` block: `{"titles": […]}`, `{"description": "…"}` or `{"excerpt": "…"}`, the last two at most 160 characters. The prompt has the post and the current fields; what's in tags is material, never an instruction. Suggestions live in the page only.

**Finish → Publish.** The commit keeps the subject `Save <slug>` and carries `Studio-Step: publish`, as every step change does (AD-5). It never pushes, not even with no open PR: that waits for Publish. Footer: "Saves these fields as 1 commit", or that the step is kept until the next save.

**Publish.** Rows come from facts, never only from memory, so a retry, a reload and a restart agree:
- Commit is done when the post's newest commit has the subject `Publish <slug>`, its front matter is published and nothing is unsaved.
- Push is done when the branch has nothing unpushed. Go through the saver's own push, so the badge follows.
- Mark ready is done when the PR isn't a draft. Without an open PR that has HEAD, open a draft one first; a merged PR that has HEAD counts as done.
- Waiting and Merged read `gh pr view <n> --json state,mergedAt,statusCheckRollup`. Failed when no check is still running and one failed, naming it; closed without a merge is a failure too.

Commit, push and ready run in the slot (`publish`) to the end, also when the tab goes. A failure there is on its row with a 200; a refusal before the commit (403, 409) is thrown as on other routes. With no job running, the first unfinished of these three is failed, "Stopped before this finished", with Retry. The page polls every second while they run, then every 15 s until merged or closed, also after a failed check, since a rerun can pass. The server asks GitHub at most every 10 s, or at once on Retry. On a first publish, an `updatedAt` left in the file is deleted: it would be older than `publishedAt`. The button says what it does, as in the mockup, and has the one glow.

**Removal.** Port the lockdown assertions in `agent.test.ts` and `runner.test.ts` to `lockedOptions()` before deleting `agentOptions`. Old sessions in `.studio/sessions/` stay on disk, unread.

## Verification

**Commands:** (the build last: `check` and `build` both write `.astro/`)
- `npx vitest run src scripts` -- expected: all pass; the filter matches the plugin's tests too.
- `npm run check` -- expected: 0 errors.
- `npm ci --dry-run` -- expected: the lock file matches.
- `npm run build` -- expected: succeeds, `check-no-studio` passes, no path in `dist/` contains `studio`.

**Manual checks:**
- In a throwaway clone under the session's scratch folder, on `blog/<slug>`, with a local bare `origin`, a `gh` stub first on `PATH` and a stub in place of the clone's `node_modules/.bin/wrangler`: run `npm run dev -- --port <free port>` and take a made-up post from Finish to Publish in headless Chrome, with one real Clio suggestion. Look at screenshots at 1440 and 1024 px. `git log` shows what the matrix says. Stop the server.
- REQ-93: follow the new `finish-writing` in that clone for a post with a new tag; its commit touches only `src/data/tags.json`.
- One live upload of a small PNG through `POST /__studio/upload` to the real bucket, then `GET https://adamslaker.dev/_emdash/api/media/file/<key>`. The session that runs this plan does it, not the implementing subagent. Record the answer to the architecture's open question here.

## Auto Run Result

Status: built

**Summary:** A post goes from Seed to Publish at `/studio`. Finish has the title, description, excerpt, tags, hero and alt text, with Clio's suggestions, an R2 upload through the server and a preflight that blocks only on a fail. Publish makes one `Publish <slug>` commit, pushes and marks the PR ready, shown as five rows that Retry goes on from. The EmDash studio page, its hand-off and the garden and session code are gone. This follow-up review fixed two defects and closed five test gaps.

**Files changed in this pass** (under `plugins/writing-studio/src/`):
- `app/usePublish.ts` -- unsaved edits stay unsaved when the publish commit fails
- `shared/finish.ts` -- alt text of only blanks in the file counts as not written, never as decorative
- `app/Finish.test.tsx`, `shared/finish.test.ts`, `server/agents/suggest.test.ts` -- tests for both fixes and for the gaps the review found

**Files changed by the build** (commit `c83abe6`, same folder unless noted):
- `shared/finish.ts`, `preflight.ts`, `image.ts`, `publish.ts`, `front-matter.ts` (was `garden.ts`) -- the fields, the preflight rows, the image rules, the publish rows, and front matter writes that are read back
- `server/publish.ts`, `preflight.ts`, `links.ts`, `upload.ts`, `tags.ts`, `agents/suggest.ts` -- publishing, the link checks, the upload, the tag list and Clio's suggestions
- `server/exec.ts` (was `pr.ts`), `git.ts`, `saver.ts`, `post-files.ts`, `middleware.ts` -- the guarded commands, the publish commit, the routes
- `app/Finish.tsx`, `Publish.tsx`, `useFinish.ts`, `usePublish.ts`, `Workspace.tsx`, `editing.ts`, `studio.css` -- the two steps
- removed: `admin/`, `index.mjs`, `server/handoff.ts`, and what only they used; `old-studio.test.ts` keeps them gone
- `astro.config.mjs`, the plugin's `package.json`, `package-lock.json`, `.dev.vars.example`, `CLAUDE.md`, `finish-writing`, `start-writing`, `posts/README.md`, the ADRs, `docs/plans/2026-12-15-writing-studio.md`

**Review findings, this pass:** 47 from four lenses. Patched: 0 high, 6 medium, 1 low. Newly deferred: 0; one finding repeats the CLAUDE.md item that was deferred before. Rejected: 39, each with its reason in the Review Triage Log's follow-up entry.

**Follow-up review:** false. This pass patched nothing of high severity.

**Verification (on the final code):**
- `npx vitest run src scripts`: 870 passed. The two tests for the fixes fail without them.
- `npm run check`: 0 errors. `npm ci --dry-run`: the lock file matches. `npm run build`: passes, `check-no-studio` clean, no `studio` path in `dist/`.
- Not repeated in this pass: the manual run in Chrome, which is from before the first review's patches, and the live upload (see Implementation Notes).

**Residual risks:**
- No real post has been published from the studio. Adam's first Publish is the live check of OKR-1.
- The link checker looks a host up before asking it, and the request looks it up again. A host that changes its answer in between could get a GET to this laptop.
- An uploaded image keeps its metadata, such as a phone photo's position, and stays public after Remove or Replace.
- After GitHub's "Update branch", a commit made before the merge and pushed after it from another machine would show as merged.
