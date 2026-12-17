---
type: epic
title: "Adam drafts blog posts with an agent panel in the dev-only Writing Studio"
okrs: []
invariants: [INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9]
sources:
  - docs/plans/2026-12-15-writing-studio.md
companions:
  - plugins/writing-studio/src/admin/StudioPage.tsx
  - plugins/writing-studio/src/admin/styles.ts
after: []
refined: true
risk: medium
status: done
---

# Writing Studio

## Description

A dev-only page in the EmDash admin where Adam picks a `digital-garden/` idea, shapes it until it has a title, point and audience, drafts it with a panel of agents that write in his voice, and hands the pinned draft to EmDash as a draft post. The clickable prototype in `plugins/writing-studio/` is the UX reference and UI baseline: its layout, styles, components and status model carry forward, and `mock.ts` and `synthetic.ts` are replaced by real files and Agent SDK sessions behind a Node dev middleware (design and spike results in the source doc).

## Outcome

Adam takes a garden idea to an EmDash draft post in one local session, with the untouched first draft saved to `blog-drafts/` for the learning loop.

## OKRs

None. See Notes.

## Invariants

- **INV-1 — Dev only:** The production build shall contain no studio plugin, no studio admin page and no `/__studio` route.
- **INV-2 — Write-once drafts:** IF a `blog-drafts/` file already exists, THEN the studio shall leave that file unchanged.
- **INV-3 — No publish or delete:** The middleware shall deny every EmDash MCP tool outside `content_list`, `content_get`, `content_create`, `content_update`, `content_compare`, `schema_get_collection`.
- **INV-4 — EmDash server only:** Every agent session shall run with `strictMcpConfig: true` and claude.ai connectors disabled.
- **INV-5 — Same origin:** IF a `/__studio` request carries an `Origin` other than the dev server, THEN the middleware shall reject it.
- **INV-6 — Explicit send:** The studio shall send idea or draft content to Anthropic only when Adam starts a session or sends a message.
- **INV-7 — One file writer:** Agent sessions shall have read-only tools on the repo, leaving every repo file write to the middleware.
- **INV-8 — Voice source:** Every agent shall take voice rules from the `writing-style` skill (`VOICE.md`, `LEARNED.md`, `SAMPLES.md`).
- **INV-9 — Public repo:** Git shall ignore `.studio/` and `.dev.vars`, so sessions and the EmDash token never reach the public repo.

## Requirements

Lists

- **REQ-01 — Garden list:** WHEN the Studio page opens, the studio shall list every `digital-garden/` idea with its front matter read from the file.
- **REQ-02 — One status:** The studio shall show each idea's status (seed, growing, ready, drafting, in EmDash, published) identically in the list and the idea card.
- **REQ-03 — Status source:** The studio shall derive "drafting" and "in EmDash" from the idea's session, and every other status from the garden file's `stage`.
- **REQ-04 — Drafts tab:** WHEN Adam opens the Drafts tab, the studio shall list `blog-drafts/` files read-only and EmDash drafts with a link to the editor.

Sessions

- **REQ-05 — Session files:** WHEN Adam starts a session on a garden idea, the middleware shall create `.studio/sessions/<slug>/` holding `session.json`, `turns.jsonl` and `current.md`.
- **REQ-06 — Restore:** WHEN Adam opens an idea that has a session, the studio shall restore its turns, versions, pinned version and hand-off state from the session files.
- **REQ-07 — Streaming:** WHEN Adam sends a message, the studio shall stream each addressed agent's reply to the page while the agent generates it.
- **REQ-08 — Stop:** WHEN Adam presses Stop, the middleware shall cancel every running Agent SDK query for that session.
- **REQ-09 — Agent memory:** The middleware shall resume each agent's own Agent SDK session across turns, so each agent keeps its context.
- **REQ-10 — Agent failure:** IF an agent query fails, THEN the studio shall show the error on that agent's turn and keep the other agents' replies.
- **REQ-11 — Send notice:** The studio shall state, beside the start and send actions, that the action sends the idea or draft to Anthropic.

Shaping

- **REQ-12 — Shape gate:** WHEN Adam opens an idea missing a title, point or audience, the studio shall open the Shape step with Clio and the Skeptic.
- **REQ-13 — First proposal:** WHEN shaping starts, Clio and the Skeptic shall open with questions and a first proposal: Clio the title, the Skeptic the point and audience.
- **REQ-14 — Structured proposal:** WHEN a shaping round finishes, the agents shall return the proposal as structured title, point and audience fields.
- **REQ-15 — Field marks:** The proposal card shall mark fields an agent just changed as "updated" and fields Adam typed as "edited by you".
- **REQ-16 — Preview:** WHILE the proposal card is open, the studio shall preview exactly what it will write to the garden file.
- **REQ-17 — Write ready:** WHEN Adam writes a proposal with all three fields filled, the middleware shall save them to the garden file and set `stage: ready`.
- **REQ-18 — Save progress:** WHEN Adam saves a proposal with any field empty, the middleware shall save the filled fields and leave the stage seed or growing.
- **REQ-19 — Shaping notes:** WHERE Adam ticks the shaping-notes option, the middleware shall append the conversation to the garden file as a short "Shaping notes" list.

Drafting

- **REQ-20 — Panel:** WHEN Adam starts drafting, the middleware shall run the Drafter, Clio, Editor and Skeptic in parallel.
- **REQ-21 — Send to one:** WHERE Adam addresses a single agent, the middleware shall send the message to that agent only.
- **REQ-22 — Only the Drafter writes:** The Drafter shall be the only agent that produces post text; Clio, Editor and Skeptic comment on it.
- **REQ-23 — Versions:** WHEN the Drafter finishes a round, the studio shall record a numbered version with a one-line summary of what changed.
- **REQ-24 — Pin:** WHEN Adam pins a version, the middleware shall write it to `current.md`, replacing any earlier pin.
- **REQ-25 — Model per role:** The middleware shall run the Drafter on Opus and the other agents on Sonnet.

Hand-off

- **REQ-26 — First-draft file:** WHEN Adam creates the EmDash draft, the middleware shall write the pinned version to `blog-drafts/<slug>.md`, the slug derived from the shaped title.
- **REQ-27 — First-draft front matter:** The first-draft file shall carry `title`, `created`, `source: writing-studio` and the garden idea's slug in its front matter.
- **REQ-28 — EmDash draft:** WHEN Adam creates the EmDash draft, an agent shall create a draft in the `posts` collection through the site MCP server.
- **REQ-29 — Link and lock:** WHEN the EmDash draft exists, the middleware shall record the post in the garden file and the session, and lock the session read-only.
- **REQ-30 — Open in editor:** WHILE an idea is in EmDash, the studio shall offer "Open in editor", linking to the post in the EmDash editor.
- **REQ-31 — Hand-off failure:** IF the EmDash draft is not created, THEN the studio shall show the error and leave the session unlocked for a retry.

Layout

- **REQ-32 — Focus layout:** WHILE a session is open, the studio shall keep the prototype's one-screen focus layout: session bar, document pane, conversation pane.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | Real lists and one Drafter session, streamed and saved, behind the dev-only plugin and middleware | REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-07, REQ-08, REQ-09, REQ-10, REQ-11, REQ-32 | INV-1, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9 | — |
| **S2** | Full panel, versions and pin, through to an EmDash draft and the first-draft file | REQ-20, REQ-21, REQ-22, REQ-23, REQ-24, REQ-25, REQ-26, REQ-27, REQ-28, REQ-29, REQ-30, REQ-31 | INV-2, INV-3, INV-4, INV-7, INV-8 | — |
| **S3** | Shaping a seed into a ready garden idea with Clio and the Skeptic | REQ-12, REQ-13, REQ-14, REQ-15, REQ-16, REQ-17, REQ-18, REQ-19 | INV-6, INV-7, INV-8 | — |

## Done when

- `npm run build` output has no studio plugin, admin page or `/__studio` route, and a test checks it (INV-1).
- Adam takes a ready idea from the Garden tab through panel drafting, pin and "Create EmDash draft"; the post opens in the EmDash editor and its body renders correctly by eye.
- `blog-drafts/<slug>.md` exists with the required front matter, and a second hand-off attempt leaves it byte-identical (INV-2).
- A test shows the middleware refuses `content_publish` and `content_permanent_delete` (INV-3).
- Adam shapes a seed to ready, and the garden file's diff matches the preview shown before writing.
- Reloading the page mid-session restores turns, versions, the pin and hand-off state; `mock.ts` and `synthetic.ts` are deleted.

## Boundaries

- Non-goal: publishing or deleting posts from the studio.
- Non-goal: running in production or any deployed environment.
- Non-goal: a general chat UI, or replacing or extending the EmDash editor.
- Non-goal: editing a post after hand-off; Adam finishes it in the EmDash editor.
- Non-goal: the Editor content panel (field-level suggestions); revisit only for surgical body edits.
- Non-goal: setting the garden item's `published` stage when the post goes live; Adam does that by hand per the garden README.
- Non-goal: starting sessions from the Drafts tab or from existing EmDash drafts.
- Touch point: `.claude/skills/writing-style/` — read by every agent, not changed here; owner: writing-style loop.
- Touch point: site MCP server at `/_emdash/api/mcp` and a personal access token in `.dev.vars` — consumed; owner: EmDash.
- Touch point: `digital-garden/README.md` and `blog-drafts/README.md` formats — followed, not changed; owner: blog workflow.

## References

- source — docs/plans/2026-12-15-writing-studio.md, sections Decisions, Architecture, Flows, Guardrails, Spike results, Prototype status and open items
- design — plugins/writing-studio/src/admin/StudioPage.tsx (prototype UI baseline: layout, components, status model)
- design — plugins/writing-studio/src/admin/styles.ts
- reference — .claude/skills/creating-plugins/references/admin-ui.md (native plugin pages, Kumo, Lingui)
- reference — digital-garden/README.md, section Front matter
- reference — blog-drafts/README.md

## Notes

- Decision (2026-12-16): No UX or architecture pass from Sally or Winston. The prototype is the UX reference and the spike results in the source doc are the architecture.
- Decision (2026-12-16): Keep the prototype as the UI baseline; `mock.ts` and `synthetic.ts` are throwaway.
- Decision (2026-12-16): Three stories, not the source doc's two. Its story 2 splits into panel-plus-hand-off and shaping, which are separate failure domains (MCP writes, garden-file writes).
- Decision (2026-12-16): Hand-off before shaping, so the riskier MCP path is proven early; ideas that are already ready can be drafted without shaping.
- Decision (2026-12-16): Shaping waits on story 2 because both change StudioPage.tsx and the middleware's garden-file writer.
- Decision (2026-12-16): No OKRs for a personal dev-only tool; `Done when` is the proof it works.
- Decision (2026-12-16): A failed agent query shows its error on that agent's turn and leaves the other agents' replies in place (REQ-10).
- Decision (2026-12-16): The hand-off records the EmDash post slug in the garden file's `post` field before publication, while `stage` stays `ready` (REQ-29).
- Decision (2026-12-16): REQ-25's Opus/Sonnet split is the spike's starting guess; S2 confirms it against real session cost.
- Decision (2026-12-16): Story 1 tries plugin registration from the integration's `command` first and falls back to the `process.argv` check; it settles whether EmDash accepts plugin registration from an integration's `astro:config:setup` (`command === 'dev'`) instead of `astro.config.mjs`'s `process.argv.includes('dev')` check. S1 settles it; INV-1's build test holds either way.
- Code (2026-12-16): `@anthropic-ai/claude-agent-sdk` is not yet in `package.json`, and `.gitignore` does not yet list `.studio/`; S1 adds both.
- Decision (2026-12-17): Adam closed the epic as done. Closure check: every `Done when` item, REQ-01 to REQ-32 and INV-1 to INV-9 were met on implementation evidence: tests, review and a live end-to-end run (see the retrospective, verdict accepted-with-open-items). Open items stay in its Action items.
- Decision (2026-12-17): Model per agent follows Adam's rule: each agent runs on the model best suited to its job, weighted accuracy first, then quality, then cost. REQ-25's Opus/Sonnet split stays as built and accepted here. A follow-up ticket chooses each role's model from a measured comparison (retrospective action item 14).
