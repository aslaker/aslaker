---
id: 5
type: story
title: "Revise and History"
parent: epic-git-backed-writing-studio
covers: [REQ-44, REQ-45, REQ-46, REQ-47, REQ-48, REQ-55, REQ-56, REQ-57, REQ-58, REQ-59, REQ-60]
okrs: [OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-5]
context: [_bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Revise.dc.html, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/ReviseNarrow.dc.html, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/History.dc.html]
after: [4]
refined: true
hitl: false
risk: medium
---

# Revise and History

## Description

In Revise, Adam makes his own pass and asks an agent only about text he selects; each reply is a suggestion card he accepts, edits or dismisses. History lists every commit that touched the post, marks his edits after agent commits (the learning signal, OKR-3), and diffs, compares and restores versions without rewriting anything.

## Requirements

### Revise and suggestion cards

- **REQ-44 — Agents only on request:** WHILE the step is Revise, the studio shall run an agent only when Adam asks about selected text.
- **REQ-44.1 — Ask about selection:** WHEN Adam selects text, the studio shall offer Ask Editor, Ask Skeptic and Ask Drafter in a toolbar and on ⌘K.
- **REQ-44.2 — Gate first (INV-3):** WHEN Adam asks about a selection with unsaved edits, the studio shall commit those edits as human before the agent runs.
- **REQ-44.3 — Card reply:** WHEN an agent answers a selection question, the studio shall show the reply as a suggestion card anchored to the selection.
- **REQ-54.1 — Send notice on asks:** The studio shall name, on Ask Editor, Ask Skeptic and Ask Drafter, each company the selection goes to and the login used.
- **REQ-12.4 — Revise gate:** WHILE `post.md` has no body text, the studio shall disable "Move to Finish →".
- **REQ-46 — Accept a card:** WHEN Adam accepts a suggestion card, the studio shall apply the change as one agent commit.
- **REQ-46.1 — Card trailers:** The studio shall give an accepted card's commit `Studio-Agent: <agent>` and `Studio-Setting: <setting>`.
- **REQ-47 — Edit a card:** WHEN Adam saves an edited suggestion card, the studio shall commit the agent's version first, as an agent commit.
- **REQ-47.1 — Then Adam's edit:** WHEN that agent commit completes, the studio shall commit Adam's edit as a human commit.
- **REQ-48 — Dismiss a card:** WHEN Adam dismisses a suggestion card, the studio shall remove the card without a commit.
- **REQ-45 — Stale card:** IF the text under a suggestion card changes, THEN the studio shall mark the card "Text changed".
- **REQ-45.1 — Dismiss only:** WHILE a card is marked "Text changed", the studio shall offer only Dismiss.
- **REQ-50.1 — Setting on cards:** The studio shall show the setting the card ran on, as `provider/model · effort`, on every suggestion card.

### History

- **REQ-55 — History list:** The studio shall list the commits that touch `posts/<slug>/`, newest first.
- **REQ-55.1 — Row fields:** Each History row shall show the author, step, summary, relative time, short SHA and pushed or unpushed state.
- **REQ-56 — Your-edit marker (OKR-3):** The studio shall mark each human commit that directly follows an agent commit with "your edit".
- **REQ-57 — Diff:** WHEN Adam selects a commit, the studio shall show its word-level diff against its parent.
- **REQ-57.1 — Front matter rows:** The studio shall show front matter changes in a diff as field rows, such as `stage: ready → draft`.
- **REQ-57.2 — Raw toggle:** WHEN Adam turns on the raw toggle, the studio shall show the raw Markdown diff.
- **REQ-58 — Compare two:** WHEN Adam shift-clicks a second commit, the studio shall show the diff between the two commits.
- **REQ-59 — Restore:** WHEN Adam restores a version, the studio shall write that version as a new human commit with the message `Restore <sha>`.
- **REQ-60 — History filters:** The studio shall filter History by All, Agent and Human.
- **REQ-85.3 — History shortcut:** WHEN Adam presses `H` outside the editor, the studio shall open History.
- **REQ-85.4 — Close and return focus:** WHEN Adam presses Esc in History, the studio shall close it and return focus to its trigger.
- **REQ-29.3 — History on read-only posts:** WHILE a read-only post is open, the studio shall keep History available.

## Invariants & Boundaries

- Binding invariants: `INV-1` (path scope), `INV-2` (labeled commits), `INV-3` (human-first gate), `INV-5` (history is append-only)
- Must not change: Restore never resets, reverts or amends; it writes a new commit through the ST-3 git port.
- Must not change: the agent runner and settings from ST-4; Revise reuses them.
- Boundary: Restore is unavailable on a read-only post (it writes); viewing and comparing stay available.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-44, REQ-44.1 | Enter Revise, type, wait | No agent runs unasked; selecting text shows the toolbar; ⌘K opens "Ask about selection" | Server spy plus component test |
| REQ-44.2, REQ-44.3 | Unsaved edits, then Ask Skeptic | Human commit `Save <slug> before skeptic`, then a card anchored to the selection | Test against a real temp repo |
| REQ-54.1 | Hover Ask Skeptic with the Skeptic on Claude | "Sends this post to Anthropic with your Claude Code login" | Component test |
| REQ-12.4 | Revise with an empty body | "Move to Finish →" disabled with the gate shown | Component test |
| REQ-46, REQ-46.1 | Accept a card | One commit `Accept skeptic suggestion on <slug>` with `Studio-Author: agent` and `Studio-Setting` | Git port test |
| REQ-47, REQ-47.1 | Edit the card's text, then save | Two commits: the agent's text, then Adam's edit as human | Git port test |
| REQ-48 | Dismiss | Card gone; no commit | Server test |
| REQ-45, REQ-45.1 | Change the anchored text after the card appears | Card reads "Text changed"; only Dismiss is offered | Component test |
| REQ-50.1 | Any card | Card shows its `provider/model · effort` | Component test |
| REQ-55, REQ-55.1, REQ-60 | Fixture history with agent, human, outside and unpushed commits | Newest first with all six fields; outside commit shows "Outside studio · <author>"; filters narrow to Agent and Human | Server test on `GET …/history` plus component test |
| REQ-56 | agent → human → human → agent → human | "your edit" on the first and third human commits only | Unit test |
| REQ-57, REQ-57.1, REQ-57.2, REQ-58 | Select a commit; shift-click another; toggle raw | Word-level diff; `stage: ready → draft` row; raw Markdown diff in mono; two-commit diff | Component test plus server test on `…/diff?a&b` |
| REQ-59 | Restore v2 | New human commit `Restore <sha>`; `post.md` equals v2; earlier commits unchanged | Test against a real temp repo |
| REQ-85.3, REQ-85.4 | Press `H`, then Esc | History opens; Esc closes it and focus returns | Component test |
| REQ-29.3 | Open a read-only post, press `H` | History opens and diffs work; Restore is disabled | Component test |

Verify: In Revise, rewrite the intro, select a paragraph and Ask Skeptic, save the card with your own edit, and see a human gate commit plus two card commits in History with "your edit" on yours; filter to Agent, shift-click two versions to compare, and restore one as a `Restore <sha>` commit.

## References

- parent — _bmad-output/epic-git-backed-writing-studio/epic-git-backed-writing-studio.md, section Requirements
- prd — _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md, section Journeys and flows (UJ-1 beat 7, UJ-2, UJ-5)
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#history
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#keyframes-an-agent-run-in-revise
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#accessibility
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Revise.dc.html
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/ReviseNarrow.dc.html
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/History.dc.html
- architecture — _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md (HTTP API, Commit message and trailers, `.studio/` layout)

## Notes

- REQ-54.1, REQ-12.4 and REQ-85.3 to REQ-85.4 are the Revise parts of REQ-54 (ST-4), REQ-12 and REQ-85 (ST-3).
- REQ-50.1 and REQ-29.3 are parts of REQ-50 (ST-4) and REQ-29 (ST-2) that only become testable here, with cards and the History drawer.
- Card anchoring (offset plus text match) and diff rendering are the builder's choice (architecture, Spine impact and deferred).
