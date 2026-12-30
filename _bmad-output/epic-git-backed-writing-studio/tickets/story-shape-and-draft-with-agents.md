---
id: 4
type: story
title: "Shape and Draft with agents"
parent: epic-git-backed-writing-studio
covers: [REQ-13, REQ-36, REQ-37, REQ-38, REQ-39, REQ-40, REQ-41, REQ-42, REQ-43, REQ-49, REQ-50, REQ-51, REQ-52, REQ-53, REQ-54, REQ-75, REQ-86]
okrs: []
invariants: [INV-1, INV-2, INV-3, INV-8, INV-9]
context: [_bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Draft.dc.html, plugins/writing-studio/src/server/agent.ts, plugins/writing-studio/src/server/adr-agent-lockdown.md, plugins/writing-studio/src/server/adr-parallel-panel.md, plugins/writing-studio/src/shared/draft.ts, plugins/writing-studio/src/admin/agents.ts]
after: [3]
refined: true
hitl: false
risk: high
---

# Shape and Draft with agents

## Description

Clio and the Skeptic propose the title, point and audience in Shape; the Drafter writes each round of `post.md` as one agent commit while Clio, the Editor and the Skeptic comment beside it. Every agent turn reads its setting fresh, shows it, and names where the post is sent; an agent set to Codex refuses until ST-7 connects it.

## Requirements

### Shape

- **REQ-36 — Shape proposals:** WHEN Adam enters Shape, the studio shall ask Clio for title proposals.
- **REQ-36.1 — Skeptic proposals:** WHEN Adam enters Shape, the studio shall ask the Skeptic for the point and the audience.
- **REQ-36.2 — Accept a proposal:** WHEN Adam accepts a proposal, the studio shall fill that field with the proposal's text as an unsaved edit.
- **REQ-36.4 — Shape writes front matter:** WHEN a Shape save commits, the studio shall write `title`, `point` and `audience` to `post.md` front matter.
- **REQ-36.5 — No post.md without a title:** WHILE the title is empty, the studio shall not create `post.md`.
- **REQ-36.3 — Shape gate:** WHILE the title, point or audience is empty, the studio shall disable "Move to Draft →".

### Draft

- **REQ-37 — Drafter writes the post:** WHEN a Drafter round completes, the studio shall write the Drafter's output as the `post.md` body in one agent commit.
- **REQ-37.1 — Drafter trailers:** The studio shall give each Drafter commit `Studio-Agent: drafter` and `Studio-Setting: <provider/model · effort>`.
- **REQ-37.2 — Front matter kept:** WHEN a Drafter round writes `post.md`, the studio shall leave the front matter unchanged.
- **REQ-38 — Panel comments only:** The studio shall show Clio, Editor and Skeptic replies in the thread without writing them to the post folder.
- **REQ-42 — Version strip:** The studio shall show each Drafter commit as a version chip with its one-line change note.
- **REQ-39 — Stop:** WHEN Adam stops the Drafter, the studio shall show the streamed text without writing it.
- **REQ-39.1 — Keep partial:** WHEN Adam clicks "Keep this partial draft", the studio shall make one agent commit with the subject marked `(stopped)`.
- **REQ-13 — No step change while streaming:** WHILE an agent reply is streaming, the studio shall disable every step change.
- **REQ-12.2 — Draft gate:** WHILE `post.md` has no body, the studio shall disable "Move to Revise →".
- **INV-3 — Human-first gate:** IF unsaved human edits exist when an agent action starts, THEN the studio shall commit them as human before the agent runs.
- **REQ-43 — Human-first notice:** WHEN the human-first gate commits edits, the studio shall post "Saved your edits first (<sha>)" in the thread.
- **REQ-40 — Agent failure:** IF an agent fails, THEN the studio shall show the error on that agent's turn and keep the other replies.
- **REQ-40.1 — No commit on failure:** IF a Drafter round fails, THEN the studio shall make no commit.
- **REQ-41 — Agent retry:** WHEN Adam clicks Retry on a failed turn, the studio shall send the same message to that agent only.
- **REQ-85.2 — Send shortcut:** WHEN Adam presses ⌘Enter in the composer, the studio shall send the message.
- **REQ-86 — Announcements:** The studio shall announce a completed agent reply once, through a polite live region.

### Settings and send notice

- **REQ-49 — Settings per turn:** The studio shall read `plugins/writing-studio/agents.config.json` and `.studio/agents.json` before every agent turn.
- **REQ-49.2 — Committed defaults:** The repo shall hold `plugins/writing-studio/agents.config.json` with an entry for each of the four agents on `claude`.
- **REQ-49.1 — Override wins whole:** WHEN an override entry exists for an agent, the studio shall use it in place of the whole default entry.
- **REQ-50 — Show the setting:** The studio shall show each agent's setting as `provider/model · effort` on the roster and on every reply.
- **REQ-51 — Keep the ran-on setting:** The studio shall keep, on each reply, the setting that produced it.
- **REQ-52 — New conversation on provider change:** WHEN an agent's provider changes, the studio shall start a new conversation for that agent only.
- **REQ-53 — Bad setting:** IF an agent's setting is invalid, THEN the studio shall show an error naming the file and the problem.
- **REQ-53.2 — Missing login:** IF the provider's login is missing, THEN the studio shall show an error on that agent's turn naming the login.
- **REQ-53.1 — Nothing sent:** IF an agent's setting is invalid, THEN the studio shall send nothing for that agent.
- **INV-8 — No silent fallback:** IF an agent setting fails, THEN the studio shall not run that agent on another provider, model or effort.
- **REQ-54 — Send notice:** The studio shall name, beside Send, each company the post goes to and the login used.
- **REQ-75 — Codex blocked before proof:** IF an agent is set to Codex and no matching secrets proof stamp exists, THEN the studio shall show an error naming `npm run proof:codex`.
- **REQ-75.1 — Codex sends nothing (INV-9):** WHILE no matching stamp exists, the studio shall send no post content to Codex.

## Invariants & Boundaries

- Binding invariants: `INV-1` (path scope), `INV-2` (labeled commits), `INV-3` (human-first gate), `INV-8` (no silent fallback), `INV-9` (Codex gate)
- Must not change: the Claude provider's lockdown in `agent.ts` (`READ_TOOLS`, `READ_DENY_RULES`, `readGate`, `strictMcpConfig`, connectors and hooks off); only the roles move from garden ideas to post folders.
- Must not change: the git port contract from ST-3; agent commits go through it like every other write.
- Boundary: the Codex runner is a stub that always refuses here, so no stamp can match yet; ST-7 builds `codexLaunch` and the attack suite that `launchHash` and `suiteHash` come from, completes the stamp matching and replaces the stub. Model ids live only in the settings files, never in code.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-36, REQ-36.1, REQ-36.2, REQ-36.3, REQ-36.4, REQ-36.5 | Enter Shape on a growing post; accept a title, edit the point | Clio titles and Skeptic point/audience proposals; front matter written; Draft button enabled only once all three are set | Server test with the SDK `query()` stub plus component test |
| REQ-37, REQ-37.1, REQ-37.2, REQ-42 | Two Drafter rounds | Two commits `Draft v1 of <slug>: …`, `Draft v2 …` with `Studio-Author: agent`, `Studio-Agent: drafter`, `Studio-Setting`; front matter bytes unchanged; v1 and v2 chips | Test against a real temp repo |
| REQ-38 | Panel replies | Thread shows them; `git status` shows no change | Server test |
| REQ-39, REQ-39.1 | Stop mid-round; then keep partial | No commit on stop; one commit `Draft v<n> of <slug> (stopped)` on keep | Server test |
| REQ-13, REQ-12.2 | Streaming reply; empty body | Every step control disabled while streaming; Revise gate shown | Component test |
| INV-3, REQ-43 | Turn sent with `pending` that differs from disk | Commit `Save <slug> before drafter` with `Studio-Author: human` lands before the agent commit; thread shows "Saved your edits first (<sha>)" | Server test |
| REQ-40, REQ-40.1, REQ-41 | Skeptic throws; Drafter throws; Retry | Error on that turn only, others kept; no commit; Retry re-sends to that agent only | Server test |
| REQ-85.2 | ⌘Enter in the composer | Message sent | Component test |
| REQ-86 | A reply completes | One polite announcement, none per token | Component test |
| REQ-49, REQ-49.1, REQ-51, REQ-52 | Edit `.studio/agents.json` between turns; switch the Skeptic's provider | Next turn uses the new setting without a restart; old replies keep their setting; only the Skeptic's conversation id resets | Server test |
| REQ-49.2 | The committed defaults file | Four entries, all `claude`, valid against the settings schema | Unit test |
| REQ-53, REQ-53.1, REQ-53.2, INV-8 | Unparsable file; unknown provider; unknown model; Claude login missing | Error names the file and field, e.g. "`.studio/agents.json`: unknown provider 'openai' for the Skeptic"; runner never called; no fallback | Unit test on `settingFor()` |
| REQ-50, REQ-54 | All four agents on Claude; one on Codex | Roster and replies show `claude/<model> · <effort>`; notice reads "Sends this post to Anthropic with your Claude Code login", then "…Anthropic and OpenAI with your Claude Code and Codex logins" | Component test |
| REQ-75, REQ-75.1 | Skeptic set to `codex/<model> · high`, no stamp | Skeptic turn errors naming `npm run proof:codex`; nothing spawned; other agents reply | Server test with a spawn spy |

Verify: Under `npm run dev` on a seeded post, enter Shape, accept Clio's title and the Skeptic's point and audience, move to Draft, steer two Drafter rounds and see v1 and v2 on the version strip as agent commits in `git log`; then set the Skeptic to Codex in `.studio/agents.json` and see its turn error with `npm run proof:codex` while the others reply.

## References

- parent — _bmad-output/epic-git-backed-writing-studio/epic-git-backed-writing-studio.md, section Requirements
- prd — _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md, section Product specifics
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#agent-settings
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#send-notice
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#step-flow
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#state-patterns
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Draft.dc.html
- architecture — _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md (Agent runner, Agent turn with the human-first gate, Tool permission table, Budgets and circuit breakers, AD-16)

## Notes

- Shape has no mockup (ux-epic, Mockups and visual references); reuse the existing proposal card pattern from the old studio page.
- REQ-12.2 is the Draft → Revise gate from REQ-12, owned by ST-3; it is listed here because the Draft step lands in this story.
- High risk: beyond the table, run one real Claude turn for each of the four agents on the local Claude Code login and confirm each reply's setting line matches the settings file. If the build machine has no Claude Code login, finish the rest and park the story at awaiting-operator with those four turns as the operator action.
- New page and server code goes in `plugins/writing-studio/src/app/` and `src/server/`; `src/admin/agents.ts` is read for reuse only, because ST-6 deletes `src/admin/`.
