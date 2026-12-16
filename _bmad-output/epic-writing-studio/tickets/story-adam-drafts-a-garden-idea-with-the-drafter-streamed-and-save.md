---
id: 1
type: story
title: "Adam drafts a garden idea with the Drafter, streamed and saved"
parent: epic-writing-studio
covers: [REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-32]
invariants: [INV-1, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9]
context: [docs/plans/2026-12-15-writing-studio.md, plugins/writing-studio/src/admin/StudioPage.tsx, plugins/writing-studio/src/admin/mock.ts, plugins/writing-studio/src/admin/synthetic.ts, plugins/writing-studio/src/index.mjs, astro.config.mjs, .claude/skills/creating-plugins/references/admin-ui.md, digital-garden/README.md]
after: []
refined: true
hitl: false
risk: high
---

# Adam drafts a garden idea with the Drafter, streamed and saved

## Description

The dev-only studio lists real garden ideas and drafts, and Adam runs a single-agent Drafter session that streams, stops and survives a reload. This builds the Node middleware, Agent SDK streaming and session files that stories 2 and 3 extend.

## Requirements

Lists

- **REQ-01 — Garden list:** WHEN the Studio page opens, the studio shall list every `digital-garden/` file except `README.md` and `_template.md`.
- **REQ-01 — Front matter:** The studio shall show each idea's title, seed, point, audience and `tended` date as read from its file.
- **REQ-01 — Fresh read:** WHEN Adam reloads the page, the studio shall show garden file changes made outside the studio.
- **REQ-01 — Bad file:** IF a garden file has unreadable front matter, THEN the studio shall list it with an error instead of failing the page.
- **REQ-02 — One status:** The studio shall show the same status label for an idea in the list and on its idea card.
- **REQ-03 — Status source:** WHEN an idea has a session in `.studio/sessions/<slug>/`, the studio shall show its status as "drafting".
- **REQ-03 — Stage status:** WHEN an idea has no session, the studio shall show the garden file's `stage` as its status.
- **REQ-04 — Drafts tab:** WHEN Adam opens the Drafts tab, the studio shall list every `blog-drafts/` Markdown file except `README.md`, with title and date, read-only.
- **REQ-04 — EmDash drafts:** The Drafts tab shall list EmDash posts in draft status, each linking to its page in the EmDash editor.
- **REQ-04 — No sessions:** The Drafts tab shall offer no action that starts a session.

Sessions

- **REQ-05 — Session files:** WHEN Adam starts a session on a garden idea, the middleware shall create `.studio/sessions/<slug>/` with `session.json`, `turns.jsonl` and `current.md`.
- **REQ-05 — Turn log:** WHEN a message is sent or an agent reply finishes, the middleware shall append it to `turns.jsonl`.
- **REQ-06 — Restore:** WHEN Adam opens an idea that has a session, the studio shall show every earlier turn from `turns.jsonl`.
- **REQ-07 — Streaming:** WHEN Adam sends a message, the studio shall show the Drafter's reply text as it arrives, before the reply finishes.
- **REQ-08 — Stop:** WHEN Adam presses Stop, the middleware shall cancel the running Agent SDK query.
- **REQ-08 — Stopped turn:** WHEN a query is cancelled, the studio shall mark that turn as stopped and accept a new message.
- **REQ-09 — Agent memory:** WHEN Adam sends a later message, the middleware shall resume the Drafter's Agent SDK session recorded in `session.json`.
- **REQ-10 — Agent failure:** IF an agent query fails, THEN the studio shall show the error on that agent's turn.
- **REQ-10 — Recover:** WHEN an agent query has failed, the studio shall accept a new message in the same session.
- **REQ-11 — Send notice:** The studio shall state beside the start and send actions that the action sends the idea or draft to Anthropic.

Layout

- **REQ-32 — Focus layout:** WHILE a session is open, the studio shall show the prototype's session bar, document pane and conversation pane within one screen.

Dev-only and lockdown

- **INV-1 — Dev only:** The studio plugin and the `/__studio` middleware shall register only when Astro runs `dev`.
- **INV-1 — Build test:** An automated test shall fail if `npm run build` output contains the studio plugin, its admin page or `/__studio`.
- **INV-5 — Same origin:** IF a `/__studio` request carries an `Origin` other than the dev server, THEN the middleware shall answer 403.
- **INV-4 — EmDash server only:** The middleware shall start every agent query with `strictMcpConfig: true` and claude.ai connectors disabled.
- **INV-7 — Read-only agents:** The middleware shall give agent queries no tool that writes, edits or deletes repo files.
- **INV-8 — Voice source:** The middleware shall start every agent query with `cwd` at the repo root and project settings, so `writing-style` loads.
- **INV-9 — Ignored files:** Git shall ignore `.studio/`.

## Invariants & Boundaries

- Binding invariants: `INV-1` (Dev only), `INV-4` (EmDash server only), `INV-5` (Same origin), `INV-6` (Explicit send), `INV-7` (One file writer), `INV-8` (Voice source), `INV-9` (Public repo)
- Must not change: normal site and EmDash admin routes, which keep running in workerd under `astro dev`.
- Must not change: the prototype's layout, styles, components and status model, apart from wiring them to real data.
- Out of this story: the other three agents, versions, pin and hand-off (story 2), and shaping (story 3). The prototype's synthetic panel and shaping may stay in place until those stories replace them; the garden and drafts lists in `mock.ts` go now.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-01 | `digital-garden/` with five ideas, README and template | Five ideas listed with their front matter; README and template absent | Middleware test on fixture folder |
| REQ-01 bad file | One garden file with broken front matter | That idea shows an error; the others list normally | Middleware test |
| REQ-03 | Idea with a session folder; idea without | "drafting"; the file's `stage` | Unit test on status derivation |
| REQ-04 | Drafts tab | `blog-drafts/` files read-only; EmDash drafts link to editor; no start action | Manual, dev server |
| REQ-05, REQ-06 | Start a session, send one message, reload | Session folder has three files; the turn shows again after reload | Manual + file check |
| REQ-07, REQ-08 | Send a message, press Stop mid-reply | Text streamed before Stop; turn marked stopped; no further text; new message accepted | Manual, dev server |
| REQ-09 | Second message referring to the first reply | Drafter answers with the first turn's context; same SDK session id in `session.json` | Manual + file check |
| REQ-10 | Agent query forced to fail | Error shown on that turn; next message works | Middleware test with a failing query stub |
| INV-5 | `curl -H 'Origin: https://evil.example' localhost:4321/__studio/garden` | 403 | Manual or middleware test |
| INV-1 | `npm run build` | Test passes: no studio plugin, admin page or `/__studio` in output | Automated test |
| INV-4, INV-7 | Options passed to the Agent SDK | `strictMcpConfig: true`, connectors disabled, no write tools | Unit test on the query options builder |

Verify: Under `npm run dev`, Adam opens a ready idea, sends a message, watches the Drafter stream, presses Stop mid-reply, reloads and sees the session restored; `npm run build` then passes the no-studio-code test.

## References

- parent — _bmad-output/epic-writing-studio/epic-writing-studio.md, sections Requirements, Invariants
- source — docs/plans/2026-12-15-writing-studio.md, sections Why there's a Node layer, Architecture, Guardrails, Spike results
- design — plugins/writing-studio/src/admin/StudioPage.tsx (SessionBar, DraftPane, ThreadPane, StatusBadge)
- reference — .claude/skills/creating-plugins/references/admin-ui.md
- reference — digital-garden/README.md, section Front matter

## Notes

- Decision (2026-12-16): Register the plugin from the integration's `astro:config:setup` `command` if EmDash accepts it; otherwise keep the `process.argv` check. Whether EmDash accepts plugin registration from the integration's `astro:config:setup` `command`. Try it first; fall back to the current `process.argv` check. The build test protects production either way.
- Decision (2026-12-16): In this story the Drafter can run on any garden idea; story 3 adds the shaping gate for ideas missing a title, point or audience.
- Decision (2026-12-16): The Drafts tab reads EmDash drafts with the admin's own logged-in session, since the personal access token only arrives in story 2.
- High-risk check beyond the criteria: with the dev server running, confirm `/blog` and `/_emdash/admin` still answer from workerd and `npm run check` passes.
