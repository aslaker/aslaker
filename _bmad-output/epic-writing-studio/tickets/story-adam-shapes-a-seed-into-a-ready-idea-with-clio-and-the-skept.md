---
id: 3
type: story
title: "Adam shapes a seed into a ready idea with Clio and the Skeptic"
parent: epic-writing-studio
covers: [REQ-12, REQ-13, REQ-14, REQ-15, REQ-16, REQ-17, REQ-18, REQ-19]
invariants: [INV-6, INV-7, INV-8]
context: [docs/plans/2026-12-15-writing-studio.md, plugins/writing-studio/src/admin/StudioPage.tsx, digital-garden/README.md, digital-garden/_template.md]
after: [1, 2]
refined: true
hitl: false
risk: medium
---

# Adam shapes a seed into a ready idea with Clio and the Skeptic

## Description

An idea missing a title, point or audience opens in the Shape step, where Clio and the Skeptic return structured proposals and Adam writes the card to the garden file as ready or saves progress. It reuses story 1's sessions and story 2's garden-file writer, and retires the last of the prototype's synthetic agents.

## Requirements

- **REQ-12 — Shape gate:** WHEN Adam opens an idea missing a title, point or audience, the studio shall open the Shape step.
- **REQ-12 — Drafting blocked:** WHILE an idea is missing a title, point or audience, the studio shall not offer "Start drafting".
- **REQ-12 — Shapers:** The middleware shall run only Clio and the Skeptic during shaping.
- **REQ-13 — First proposal:** WHEN shaping starts, Clio shall propose a title with questions.
- **REQ-13 — First proposal, Skeptic:** WHEN shaping starts, the Skeptic shall propose a point and an audience with questions.
- **REQ-13 — Reply to one:** WHERE Adam addresses Clio or the Skeptic alone, the middleware shall send the message to that agent only.
- **REQ-14 — Structured proposal:** WHEN a shaping reply finishes, the middleware shall return the agent's proposed fields as structured title, point and audience values.
- **REQ-14 — Bad structure:** IF a shaping reply has no readable fields, THEN the studio shall show the reply and leave the card unchanged.
- **REQ-15 — Updated mark:** WHEN an agent changes a field, the proposal card shall mark that field "updated".
- **REQ-15 — Edited mark:** WHEN Adam types in a field, the proposal card shall mark that field "edited by you".
- **REQ-15 — Card wins:** The middleware shall save the card's current values, not the agents' last proposal.
- **REQ-16 — Preview:** WHILE the proposal card is open, the studio shall show exactly the front matter and text it will write.
- **REQ-17 — Write ready:** WHEN Adam writes a card with all three fields filled, the middleware shall save them to the garden file with `stage: ready`.
- **REQ-17 — Tended:** WHEN the middleware writes a garden file, it shall set `tended` to today's date.
- **REQ-18 — Save progress:** WHILE any card field is empty, the studio shall label the write action "Save progress".
- **REQ-18 — Stage kept:** WHEN Adam saves progress, the middleware shall save the filled fields and leave `stage` seed or growing.
- **REQ-19 — Shaping notes:** WHERE Adam ticks the shaping-notes option, the middleware shall append the conversation to the garden file as a short "Shaping notes" list.
- **REQ-19 — Notes off:** WHILE the option is unticked, the middleware shall leave the garden file's body unchanged.
- **REQ-17 — Ready moves on:** WHEN an idea becomes ready, the studio shall offer "Start drafting" in the same session.
- **REQ-17 — Untouched rest:** The middleware shall leave every other front matter field and the file's body unchanged, apart from the shaping notes.

## Invariants & Boundaries

- Binding invariants: `INV-6` (Explicit send), `INV-7` (One file writer), `INV-8` (Voice source)
- Must not change: the garden README's stages; shaping never sets `published` or `post`.
- Must not change: ideas that already have a title, point and audience open straight into drafting.
- `synthetic.ts` and the rest of `mock.ts` are deleted by the end of this story.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-12 | Open `what-makes-good-architecture` (seed, no title) | Shape step with Clio and Skeptic; no "Start drafting" | Manual, dev server |
| REQ-13, REQ-14, REQ-15 | Start shaping; reply to the Skeptic only; type a title | Card filled from both agents' fields; Skeptic's changes marked "updated"; title marked "edited by you" | Manual |
| REQ-14 bad structure | Stubbed reply with no fields | Reply shown; card unchanged | Middleware test |
| REQ-16, REQ-17, REQ-19 | All three filled, notes ticked, write | Garden file diff equals the preview; `stage: ready`; `tended` today; "Shaping notes" list appended | Manual + `git diff` |
| REQ-18 | Point left empty, save | Button reads "Save progress"; filled fields saved; `stage` unchanged | Middleware test on fixture file |
| REQ-17 untouched | Garden file with existing notes and fields | Only title, point, audience, stage, tended and optional notes change | Middleware test |
| REQ-17 ready | After writing ready | "Start drafting" available; idea status "ready" | Manual |

Verify: Adam shapes a seed over two rounds, edits one field by hand, previews, writes with shaping notes on, and the garden file's diff matches the preview with `stage: ready`.

## References

- parent — _bmad-output/epic-writing-studio/epic-writing-studio.md, sections Requirements, Invariants
- source — docs/plans/2026-12-15-writing-studio.md, section Flows (step 2)
- design — plugins/writing-studio/src/admin/StudioPage.tsx (ProposalCard, ThreadPane)
- reference — digital-garden/README.md, sections How an idea grows, Front matter
- reference — digital-garden/_template.md
