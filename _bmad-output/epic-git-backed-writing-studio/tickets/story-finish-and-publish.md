---
id: 6
type: story
title: "Finish and Publish"
parent: epic-git-backed-writing-studio
covers: [REQ-11, REQ-61, REQ-62, REQ-63, REQ-64, REQ-65, REQ-66, REQ-67, REQ-68, REQ-69, REQ-70, REQ-71, REQ-72, REQ-73, REQ-74, REQ-88, REQ-90, REQ-91, REQ-92, REQ-93, REQ-102]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-5, INV-6, INV-7, INV-10]
context: [_bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Finish.dc.html, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Publish.dc.html, plugins/writing-studio/src/index.mjs, plugins/writing-studio/src/server/handoff.ts, astro.config.mjs, src/lib/blog-images.ts, wrangler.jsonc, .claude/skills/finish-writing/SKILL.md, .github/workflows/auto-merge.yml]
after: [5]
refined: true
hitl: false
risk: high
---

# Finish and Publish

## Description

In Finish, Adam sets the title, description, excerpt, tags, hero image and alt text, with Clio suggestions, an R2 upload through the studio server and a preflight that blocks only on a fail. Publish commits `stage: published` with the publish trailer, pushes and marks the PR ready, so auto-merge lands the post (OKR-1). With Seed to Publish now on `/studio`, the old EmDash Writing Studio page and hand-off flow are removed.

## Requirements

### Finish fields

- **REQ-61 — Title field:** The studio shall show an editable title in Finish with "Suggest with Clio".
- **REQ-62 — Field suggestions:** WHEN Adam clicks "Suggest with Clio" on the title, description or excerpt, the studio shall show Clio's proposal as a field suggestion.
- **REQ-54.2 — Send notice on suggestions:** The studio shall name, on every "Suggest with Clio", each company the post goes to and the login used.
- **REQ-62.1 — Accept or dismiss:** The studio shall offer Accept and Dismiss on every field suggestion.
- **REQ-63 — Description count:** IF the description exceeds 160 characters, THEN the studio shall warn beside the field.
- **REQ-64 — Excerpt field:** The studio shall show an optional excerpt field with a blog list preview cut off after 2 lines.
- **REQ-64.1 — Empty excerpt preview:** WHILE the excerpt is empty, the studio shall show the description in the blog list preview.
- **REQ-64.2 — Empty excerpt note:** WHILE the excerpt is empty, the studio shall say "Empty. The blog list shows the description" beside the field.
- **REQ-65 — Tags field:** The studio shall offer tags from `src/data/tags.json`.
- **REQ-65.1 — New tag:** WHEN Adam enters a term not on the tag list, the studio shall add it to the post as a "new" tag.
- **REQ-66 — Missing tag list:** IF the tag list is missing, THEN the studio shall accept every tag as new and say "No tag list yet: every tag is new".
- **REQ-93 — New tags join the list:** WHEN a post carries a tag not on the tag list, `finish-writing` shall add the tag to `src/data/tags.json` in a normal commit.

### Image upload

- **REQ-67 — Upload through the server:** WHEN Adam adds an image, the studio server shall upload it with `wrangler r2 object put --remote` to the `MEDIA` bucket.
- **REQ-67.1 — Key only:** WHEN an upload completes, the studio server shall return only the key `blog/<slug>/<hash>-<name>.<ext>`.
- **REQ-68 — Upload limits:** IF an image isn't JPEG, PNG or WebP, or exceeds 20 MB, THEN the studio shall reject it with the reason and the limit.
- **REQ-69 — Undersized image:** IF an image is smaller than 2400×1260 or not 1.91:1, THEN the studio shall warn with a crop preview.
- **REQ-70 — Upload not set up:** IF `wrangler` isn't logged in, THEN the studio shall show "Image upload isn't set up: run `npx wrangler login`".
- **REQ-71 — Alt text:** WHEN an image upload completes, the studio shall move focus to its alt text field.
- **REQ-67.2 — Cancel upload:** WHEN Adam clicks Cancel on a running upload, the studio shall stop the upload and keep the hero field unchanged.
- **REQ-12.3 — Upload blocks Publish:** WHILE an upload is running, the studio shall disable "Move to Publish →".
- **INV-7 — No token in the browser:** The studio shall keep the Wrangler login and every other credential on its server.

### Preflight

- **REQ-72 — Preflight:** The studio shall run every row in EXPERIENCE.md's Preflight rows table.
- **REQ-72.1 — Fail blocks:** WHILE any preflight row fails, the studio shall disable "Move to Publish →".
- **REQ-72.2 — Warn passes:** WHILE preflight rows only warn, the studio shall allow "Move to Publish →".
- **REQ-90 — Empty title fails:** IF the title is empty, THEN the preflight shall fail the Title row.
- **REQ-91 — Broken link fails:** IF a local or outside link returns 404 or 410, or its host doesn't resolve, THEN the preflight shall fail the Links row.
- **REQ-92 — Uncheckable link warns:** IF a link check is refused or times out, THEN the preflight shall warn on the Links row.

### Publish

- **REQ-11 — Finish to Publish skips the push:** WHEN Adam moves from Finish to Publish, the studio shall commit the Finish fields without a push.
- **REQ-73 — Publish commit:** WHEN Adam confirms Publish, the studio shall commit `stage: published` with `publishedAt`.
- **REQ-73.1 — Already published:** WHEN Adam publishes a post that is already published, the studio shall keep `publishedAt` and set `updatedAt`.
- **REQ-88 (OKR-1) — Publish trailer:** WHEN the studio commits a publish, the studio shall add `Studio-Step: publish` to that commit.
- **REQ-73.2 — Push:** WHEN the publish commit completes, the studio shall push the branch.
- **REQ-73.3 — Mark ready:** WHEN the push completes, the studio shall mark the PR ready with `gh pr ready`.
- **REQ-73.4 — Progress rows:** The studio shall show Commit, Push, Mark ready, Waiting for checks and Merged as progress rows.
- **REQ-74 — Publish progress failure:** IF a Publish step fails, THEN the studio shall show the reason on that row with Retry.
- **REQ-74.1 — Idempotent retry:** WHEN Adam retries Publish, the studio shall restart from the failed row and count completed rows as done.

### Old studio removed

- **REQ-102 — Old studio page removed:** The repo shall contain no EmDash Writing Studio plugin page, hand-off route or garden route.
- **REQ-102.1 — CLAUDE.md follows:** WHEN the old page is removed, `CLAUDE.md` shall describe the studio at `/studio` without the EmDash hand-off.
- **REQ-102.2 — finish-writing follows:** WHEN the old page is removed, `finish-writing` shall describe the PR the studio opened, without the EmDash hand-off.
- **REQ-102.3 — start-writing checked:** WHEN the old page is removed, `start-writing` shall name no EmDash admin page or dev-bypass link.

## Invariants & Boundaries

- Binding invariants: `INV-1` (path scope), `INV-2` (labeled commits), `INV-5` (history is append-only), `INV-6` (dev-only), `INV-7` (no token in the browser), `INV-10` (hidden until published)
- Must not change: the studio never calls `gh pr merge`; `auto-merge.yml` merges with a merge commit (AD-9).
- Must not change: `heroUrl()` and the EmDash media route, which slice 3 replaces.
- Must not change: the studio never writes `src/data/tags.json`; only `finish-writing` does, in a normal commit.
- Must not change: `check-no-studio` in `npm run build` still passes after the old page goes.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-54.2 | Hover "Suggest with Clio" | Notice names Anthropic and the Claude Code login | Component test |
| REQ-61, REQ-62, REQ-62.1 | Suggest on title, description, excerpt | A field suggestion with Accept and Dismiss; Accept fills the field | Component test with the SDK stub |
| REQ-63, REQ-64, REQ-64.1 | 161-char description; empty excerpt | Warning beside the description; preview shows the description cut at 2 lines and says so | Component test |
| REQ-65, REQ-65.1, REQ-66 | `tags.json` with `ai`; enter `ai` and `agents`; delete the file | `ai` offered; `agents` shows a "new" pill; with no file every tag is new and the field says so | Server test on `GET /__studio/tags` plus component test |
| REQ-93 | A post with tag `agents` not on the list | `finish-writing` adds `agents` to `src/data/tags.json` in a commit outside `posts/` | Skill instruction review plus a dry run |
| REQ-67, REQ-67.1, INV-7 | Upload a PNG | `wrangler r2 object put adamslaker-dev-media/blog/<slug>/<hash>-<name>.png --file <tmp> --content-type image/png --remote` through `guardedRun`, no shell; response is `{key}` only | Server test with a `Runner` stub |
| REQ-68 | A GIF; a 24 MB JPEG | "Too large (24 MB, limit 20 MB)" and a type error | Server test |
| REQ-69, REQ-71 | 1600×900 PNG | Warning with a crop preview; upload continues; focus lands on alt text | Component test |
| REQ-70 | `wrangler whoami` fails | "Image upload isn't set up: run `npx wrangler login`" | Server test |
| REQ-12.3, REQ-67.2 | Upload in progress; then Cancel | "Move to Publish →" disabled; other fields editable; Cancel stops it and the hero field is unchanged | Component test |
| REQ-72, REQ-72.1, REQ-72.2, REQ-90 | Each preflight row's warn and fail fixture; empty title | Each row reports the right result; a fail blocks Publish, warns don't | Unit test per row |
| REQ-91, REQ-92 | Local link to a missing post; outside link 404; 410; unresolvable host; LinkedIn status 999; timeout | Fail, fail, fail, fail, warn, warn | Server test with a fake fetch and DNS |
| REQ-11 | Finish → Publish | One commit with the Finish fields; no push | Git port test |
| REQ-73, REQ-73.2, REQ-73.3, REQ-88 | Confirm Publish | Commit `Publish <slug>` with `stage: published`, `publishedAt`, `Studio-Author: human`, `Studio-Step: publish`; push; `gh pr ready <n>` | Test with a bare remote and a `gh` stub |
| REQ-73.1 | Publish an already published post | `publishedAt` unchanged; `updatedAt` set | Git port test |
| REQ-73.4, REQ-74, REQ-74.1 | `gh pr ready` fails, then Retry | Mark ready row shows the reason and Retry; retry skips Commit and Push | Server test |
| REQ-102, REQ-102.1, REQ-102.2, REQ-102.3 | After removal | No `src/admin/`, no plugin descriptor, no `writingStudioPlugin()` in `astro.config.mjs`, no `handoff.ts` or garden routes; `CLAUDE.md`, `finish-writing` and `start-writing` name no hand-off or EmDash studio page; `npm run build` passes | Code search test plus `npm run build` |
| INV-10 | A post at `stage: draft` merged to main | The site build doesn't render it | Existing site test |

Verify: In tests, a drafted post fills Finish, uploads a hero through the `Runner` stub, passes the preflight and publishes: one `Publish <slug>` commit with `Studio-Step: publish`, a push, and `gh pr ready <n>`. Adam's live check, after the build: his first real Publish turns the PR ready, auto-merge merges it, and the publish commit on main carries `Studio-Step: publish`.

## References

- parent — _bmad-output/epic-git-backed-writing-studio/epic-git-backed-writing-studio.md, section Requirements
- prd — _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md, section Rules, edge cases and failure modes
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#preflight-rows
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#excerpt
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#tags
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#image-upload
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#state-patterns
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Finish.dc.html
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Publish.dc.html
- architecture — _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md (Publish, Tool permission table, AD-3, AD-9, AD-13)

## Notes

- The epic's Decision of 2026-12-29 applies: REQ-90 and REQ-91 replace the `[ASSUMPTION]` Title and Links rows of EXPERIENCE.md's Preflight rows table.
- REQ-12.3 is the upload part of REQ-12's forward gates (ST-3); it is listed here because the upload lands in this story.
- The title field in Finish has no mockup; follow Finish.dc.html's other fields.
- High risk: beyond the table, the builder makes one live upload of a small PNG through `POST /__studio/upload` to the remote bucket (architecture AD-13 makes this test write the first step). It also answers the architecture's open question: does the EmDash media route serve a key that isn't in D1? Record the answer in this story's plan. If `wrangler` isn't logged in on the build machine, finish the rest and park the story at awaiting-operator with that upload as the operator action.
- The build publishes no real post; Adam's first real Publish is the live check of OKR-1.
