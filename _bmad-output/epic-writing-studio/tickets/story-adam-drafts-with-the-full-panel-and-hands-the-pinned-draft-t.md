---
id: 2
type: story
title: "Adam drafts with the full panel and hands the pinned draft to EmDash"
parent: epic-writing-studio
covers: [REQ-20, REQ-21, REQ-22, REQ-23, REQ-24, REQ-25, REQ-26, REQ-27, REQ-28, REQ-29, REQ-30, REQ-31]
invariants: [INV-2, INV-3, INV-4, INV-7, INV-8]
context: [docs/plans/2026-12-15-writing-studio.md, plugins/writing-studio/src/admin/StudioPage.tsx, blog-drafts/README.md, digital-garden/README.md]
after: [1]
refined: true
hitl: false
risk: high
---

# Adam drafts with the full panel and hands the pinned draft to EmDash

## Description

On story 1's middleware and session files, all four agents draft together or one at a time, the Drafter produces numbered versions, and Adam pins one and creates the EmDash draft plus the write-once first-draft file. Adam creates the EmDash personal access token and puts it in `.dev.vars` before the hand-off can run.

## Requirements

Panel

- **REQ-20 — Panel:** WHEN Adam starts drafting, the middleware shall start the Drafter, Clio, Editor and Skeptic queries at the same time.
- **REQ-20 — Separate streams:** The studio shall stream each agent's reply into its own turn as it arrives.
- **REQ-20 — Separate sessions:** The middleware shall keep one Agent SDK session per agent in `session.json` and resume it on each later turn.
- **REQ-21 — Send to all:** WHEN Adam sends a message addressed to the panel, the middleware shall send it to all four agents.
- **REQ-21 — Send to one:** WHERE Adam addresses a single agent, the middleware shall send the message to that agent only.
- **REQ-22 — Only the Drafter writes:** The Drafter shall be the only agent whose reply becomes a draft version.
- **REQ-22 — Comments see the draft:** WHEN Clio, Editor or Skeptic run, the middleware shall give them the latest Drafter version to comment on.
- **REQ-25 — Model per role:** The middleware shall run the Drafter on Opus and Clio, Editor and Skeptic on Sonnet.

Versions and pin

- **REQ-23 — Versions:** WHEN a Drafter reply finishes, the middleware shall save it as the next numbered version (v1, v2, …).
- **REQ-23 — Change summary:** Each version shall carry a one-line summary of what changed, shown in the thread and the version tabs.
- **REQ-23 — Restore versions:** WHEN Adam reopens the session, the studio shall show every saved version and its summary.
- **REQ-24 — Pin:** WHEN Adam pins a version, the middleware shall write that version to `current.md`.
- **REQ-24 — Re-pin:** WHEN Adam pins a different version, the middleware shall replace `current.md` with it.
- **REQ-24 — Pin shown:** The studio shall mark the pinned version after a reload.

Hand-off

- **REQ-26 — Hand-off gate:** WHILE no version is pinned, the studio shall disable "Create EmDash draft".
- **REQ-26 — First-draft file:** WHEN Adam creates the EmDash draft, the middleware shall write the pinned version to `blog-drafts/<slug>.md`, the slug derived from the idea's title.
- **REQ-27 — Front matter:** The middleware shall write `title`, `created`, `source: writing-studio` and the garden idea's slug in the first-draft file's front matter.
- **INV-2 — Write once:** IF `blog-drafts/<slug>.md` already exists, THEN the middleware shall leave it unchanged and continue the hand-off.
- **REQ-28 — EmDash draft:** WHEN Adam creates the EmDash draft, an agent shall create a `posts` draft from the pinned version through the site MCP server.
- **REQ-28 — Title and slug:** The middleware shall create the EmDash draft with the idea's title and the first-draft file's slug.
- **REQ-29 — Garden link:** WHEN the EmDash draft exists, the middleware shall write the post's slug to the garden file's `post` field.
- **REQ-29 — Stage kept:** The middleware shall leave the garden file's `stage` unchanged at hand-off.
- **REQ-29 — Session link:** WHEN the EmDash draft exists, the middleware shall record the post's id and slug in `session.json`.
- **REQ-29 — In EmDash:** WHEN the EmDash draft exists, the studio shall show the idea's status as "in EmDash" in the list and the idea card.
- **REQ-29 — Lock:** WHILE an idea is in EmDash, the studio shall disable sending, pinning and hand-off for its session.
- **REQ-30 — Open in editor:** WHILE an idea is in EmDash, the studio shall show "Open in editor", linking to the post in the EmDash editor.
- **REQ-31 — Hand-off failure:** IF the EmDash draft is not created, THEN the studio shall show the error.
- **REQ-31 — Retry:** IF the EmDash draft is not created, THEN the middleware shall leave the session unlocked for a retry.
- **REQ-31 — Missing token:** IF `.dev.vars` has no EmDash token, THEN the studio shall say so before any agent runs the hand-off.

Lockdown

- **INV-3 — Allowlist:** The middleware shall deny every EmDash MCP tool except `content_list`, `content_get`, `content_create`, `content_update`, `content_compare`, `schema_get_collection`.
- **INV-4 — EmDash server only:** The middleware shall connect hand-off agents to the site MCP server only, with claude.ai connectors disabled.

## Invariants & Boundaries

- Binding invariants: `INV-2` (Write-once drafts), `INV-3` (No publish or delete), `INV-4` (EmDash server only), `INV-7` (One file writer), `INV-8` (Voice source)
- Must not change: existing `blog-drafts/` files and the `learn-blog-finals` loop that reads them.
- Must not change: the post after hand-off; the studio never calls `content_update` on a handed-off post.
- Out of this story: shaping (story 3). Only ideas that already have a title can be handed off until story 3 lands. The synthetic drafting rounds in `synthetic.ts` go now.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-20, REQ-21 | Start drafting, then send one message to Clio only | Four streams on start; only Clio answers the second message | Manual, dev server |
| REQ-22 | Panel round | Only the Drafter's turn produces a version; others comment on it | Manual |
| REQ-23, REQ-24 | Two rounds, pin v1, re-pin v2, reload | v1 and v2 with summaries; v2 marked pinned; `current.md` equals v2 | Manual + file check |
| REQ-26, REQ-27 | Create EmDash draft for "Teaching an agent my voice" | `blog-drafts/teaching-an-agent-my-voice.md` with title, created, `source: writing-studio`, garden slug | File check |
| INV-2 | Hand-off retried with the first-draft file already present | File byte-identical; hand-off completes | Middleware test |
| REQ-28 | After hand-off | Draft post in EmDash admin with the title; body renders correctly in the editor by eye | Manual |
| REQ-29, REQ-30 | After hand-off, reload | "in EmDash" in list and card; send, pin and hand-off disabled; "Open in editor" opens the post; garden `post` set, `stage` unchanged | Manual + file check |
| REQ-31 | MCP server unreachable, or no token | Error shown; session stays unlocked; no `post` written | Middleware test |
| INV-3 | Agent asks for `content_publish`, `content_permanent_delete`, `schema_delete_collection` | Each denied; allowlisted tools allowed | Unit test on `canUseTool` |
| REQ-25 | Query options per agent | Drafter on Opus; others on Sonnet | Unit test |

Verify: Adam runs two panel rounds on a ready idea, pins v2, creates the EmDash draft, opens it in the editor and checks the body by eye; the first-draft file has the right front matter and a retry leaves it unchanged.

## References

- parent — _bmad-output/epic-writing-studio/epic-writing-studio.md, sections Requirements, Invariants
- source — docs/plans/2026-12-15-writing-studio.md, sections Decisions, Flows, Spike results, Prototype status and open items
- design — plugins/writing-studio/src/admin/StudioPage.tsx (PanelPicker, DraftPane, ThreadPane, HandOff, Steps)
- reference — blog-drafts/README.md
- reference — digital-garden/README.md, section Front matter

## Notes

- Human step: Adam creates a personal access token (scopes `content:read`, `content:write`, `schema:read`) per the source doc's spike results and adds it to `.dev.vars`. The story adds the token variable, commented, to `.dev.vars.example`.
- Open question: Real-session cost of the Opus/Sonnet split (REQ-25). Record the reported cost of one panel round in the PR; Adam decides whether to change it.
- High-risk check beyond the criteria: after hand-off, confirm in the EmDash admin that the post's status is draft, not published, and no other post changed.
- From story 1: studio agents get Read, Grep and Glob pre-approved for any path (allowedTools in plugins/writing-studio/src/server/agent.ts), so scope or deny reads of .dev.vars and .wrangler/ before the EmDash token lands in .dev.vars.
