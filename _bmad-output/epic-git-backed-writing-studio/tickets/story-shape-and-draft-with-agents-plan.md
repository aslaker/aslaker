---
title: 'ST-4: Shape and Draft with agents'
type: feature
ticket: '4'
created: '2026-12-29'
status: done
baseline_revision: '44918227e18636c466d17dcdee797567de4e33a6'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/epic-git-backed-writing-studio/tickets/story-shape-and-draft-with-agents.md
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/DESIGN.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/mockups/Draft.dc.html
  - plugins/writing-studio/src/server/agent.ts
  - plugins/writing-studio/src/server/adr-agent-lockdown.md
  - plugins/writing-studio/src/server/adr-parallel-panel.md
  - plugins/writing-studio/src/shared/draft.ts
  - plugins/writing-studio/src/admin/agents.ts
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Traces:** REQ-13, REQ-36, REQ-37, REQ-38, REQ-39, REQ-40, REQ-41, REQ-42, REQ-43, REQ-49, REQ-50, REQ-51, REQ-52, REQ-53, REQ-54, REQ-75, REQ-86, INV-1, INV-2, INV-3, INV-8, INV-9

**Problem:** `/studio` saves Adam's own edits, but its agent rail is switched off: Shape has no fields and nothing writes a draft.

**Approach:** Add agent turns to Shape and Draft. Clio and the Skeptic propose the title, point and audience; the Drafter writes `post.md` as one agent commit per round through the ST-3 git port; Clio, the Editor and the Skeptic comment in a thread. Every turn reads its setting fresh, shows it and names where the post goes. Codex refuses until ST-7.

## Boundaries & Constraints

**Always:**
- INV-1: IF a studio commit would include a path outside this worktree's post folder, THEN the studio shall refuse the commit.
- INV-2: The studio shall add `Studio-Author` and `Studio-Step` trailers to every studio commit (and `Studio-Post`; agent commits also `Studio-Agent` and `Studio-Setting`).
- INV-3: IF unsaved human edits exist when an agent action starts, THEN the studio shall commit them as human before the agent runs.
- INV-8: IF an agent setting fails, THEN the studio shall not run that agent on another provider, model or effort.
- INV-9: WHILE no secrets proof has passed for the current Codex version, macOS version, launch config, attack suite and the agent's model, the studio shall send no post content to Codex.
- The Claude lockdown stays as it is: `READ_TOOLS`, `READ_DENY_RULES`, `readGate`, `strictMcpConfig`, connectors and hooks off. The old page and `/studio` share one copy of it.
- Agent commits go through the git port, its queue and its guard, like every other write. No text an agent wrote is ever labeled human, and no edit of Adam's is ever labeled agent.
- `/studio` takes model ids from the settings files only.
- A failure or a stop never loses text: Adam's message, his edits and what streamed stay visible.

**Never:**
- Agents in Revise, suggestion cards, History contents, Restore (ref 5). Clio in Finish, preflight, publishing, removing `src/admin/` or the garden routes (ref 6). `codexLaunch`, stamp matching, `proof:codex`, spawning `codex` even for its version (ref 7).
- Break the old EmDash studio page, or edit its existing tests (`src/admin/*`, `agent.test.ts`, the garden and hand-off tests).
- A settings screen, or a default from another layer when a setting fails.
- Contact GitHub or a real model from an automated test.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-36, REQ-36.1 | Enter Shape | "Move to Shape →" on a growing post | Clio is asked for titles, the Skeptic for the point and audience, once per entry; each proposal shows by its field with author and setting | A reload doesn't ask again; an agent's failure shows on its turn with Retry |
| REQ-36.2 | Accept | Accept on a proposal | The field holds the proposal's text; badge says unsaved; no commit yet | No error expected |
| REQ-36.4, REQ-36.5 | Shape save | Title set; then no title | `title`, `point`, `audience` in `post.md` front matter; without a title no `post.md` is made and what was typed is still kept | An emptied title never breaks an existing `post.md` |
| REQ-36.3 | Shape gate | Any of the three empty | "Move to Draft →" disabled, gate shown; enabled once all three are set | The server refuses the same move (409) |
| REQ-37, REQ-37.1, REQ-37.2, REQ-42 | Two Drafter rounds | Two messages | Commits `Draft v1 of <slug>: <note>` and `Draft v2 …` with `Studio-Author: agent`, `Studio-Agent: drafter`, `Studio-Setting`, `Studio-Step: draft`, `Studio-Post`; front matter bytes unchanged; chips v1 and v2 with their notes | Empty reply: error, no commit. Same text: no commit, and the turn says so |
| REQ-37 | Post changes during a round | The body on disk changed since the round started; or only `notes.md` or front matter did | Body: error on the turn, no commit, nothing overwritten. Others: committed as human first, then the agent commit | Text stays in the thread |
| REQ-38 | Panel replies | Clio, Editor, Skeptic answer | In the thread; `git status` shows no change | No error expected |
| REQ-39, REQ-39.1 | Stop, then keep | Stop mid-round; "Keep this partial draft" | Streamed text shown, no commit; then one commit `Draft v<n> of <slug> (stopped)` with the turn's setting | Offered once, for the latest Drafter turn, never for an empty one |
| REQ-13, REQ-12.2 | Step controls | A reply streams; `post.md` has no body | Stepper and footer disabled; "Move to Revise →" disabled with its gate | The server refuses a step change during a turn (409) |
| INV-3, REQ-43 | Human-first gate | Turn sent with edits that differ from disk | `Save <slug> before drafter`, `Studio-Author: human`, lands before the agent commit; thread shows "Saved your edits first (<sha>)" | Stale base: 409, conflict prompt, nothing sent, the message stays in the composer |
| REQ-40, REQ-40.1 | An agent fails | The Skeptic throws; the Drafter throws or times out | Error on that turn, the others kept; no commit | Retry shows on the failed turn |
| REQ-41 | Retry | Retry on a failed turn | The same message goes to that agent only; its reply takes the failed turn's place | No error expected |
| REQ-85.2 | ⌘Enter | In the composer | The message is sent | An empty message isn't |
| REQ-86 | Reply completes | Tokens stream, then the reply ends | One polite announcement per reply, none per token | No error expected |
| REQ-49, REQ-49.1, REQ-51, REQ-52 | Settings change between turns | Edit `.studio/agents.json`; switch the Skeptic's provider | The next turn uses it without a restart; the override replaces the whole entry; old replies keep their setting; only the Skeptic's conversation id resets | An override with a missing field is an error, not a merge |
| REQ-49.2 | Committed defaults | `agents.config.json` | Four entries, all `claude`, valid | No error expected |
| REQ-53, REQ-53.1, INV-8 | Bad setting | Unparsable file; unknown provider, model, effort or agent name; an effort the model doesn't have | Error on that agent's turn, e.g. "`.studio/agents.json`: unknown provider 'openai' for the Skeptic. Use claude or codex."; the runner is never called | Other agents still reply; an override file that doesn't parse stops every agent |
| REQ-53.2 | Missing login | Claude Code isn't logged in | Error naming the Claude Code login; the runner is never called | Retry checks again |
| INV-8 | Claude Code switches models by itself | The reply comes from another model than the setting's | Error on the turn, no commit | Text isn't used |
| REQ-50, REQ-54 | Settings and notice | All on Claude; one on Codex | Roster and replies show `claude/<model> · <effort>`; "Sends this post to Anthropic with your Claude Code login", then "Sends this post to Anthropic and OpenAI with your Claude Code and Codex logins" | An addressee with a broken setting isn't counted; it changes with the addressee and with the settings |
| REQ-75, REQ-75.1, INV-9 | Skeptic on Codex | No stamp can match yet | Its turn errors naming `npm run proof:codex`; nothing spawned; the others reply | No error expected |
| INV-2, INV-1 | Wrong place | A turn, stop or keep for another post; blocked git; a step without agents | 403; 409 with the reason; 409. Nothing sent or written | No error expected |

</intent-contract>

## Code Map

- `plugins/writing-studio/src/server/agent.ts` -- `agentOptions()` holds the lockdown, `runTurn()` streams one query. Extract the lockdown so both paths use it; `AGENTS` and `SHAPING_ROLES` (with their models) stay for the old page until ref 6. The prompts and `VOICE`, `COMMENTER` are the source for the new roles.
- `plugins/writing-studio/src/server/git.ts` -- `PostCommit.author` is human only and `commitNow` builds the trailers: add the agent author. `FORMAT`/`Commit` have no subject: add it. `RULES` needs a read-only `show` limited to `<sha>:posts/<slug>/post.md`.
- `plugins/writing-studio/src/server/saver.ts` -- `change()` is the only commit path: hash check, `written`/`reported` bookkeeping, stage, step file, buffer. Generalize it, don't write a second one. `sameText` ignores front matter, so it would drop buffered Shape fields. `writeLocal` is the atomic write to reuse. `afterCommit("save")` opens the PR. The `committed` event says `author: "human"`.
- `plugins/writing-studio/src/server/middleware.ts` -- `turn()` has the SSE, `running` and close-means-stop patterns; `write()` and `editsFrom()` are the `/posts` side. Put the new code in its own module and leave only routes here.
- `plugins/writing-studio/src/server/post-files.ts` -- `readView` has the post's commits: versions come from there.
- `plugins/writing-studio/src/shared/draft.ts` -- `splitChangeNote`, `fallbackSummary`: reuse. `shared/garden.ts` -- `splitProposal` (take its block parsing out for reuse), `setFrontMatterField` (writes a bare `key:` when empty, which `postSchema` refuses in `post.md`), `splitFile`, `joinFile`, `cleanField`.
- `plugins/writing-studio/src/shared/post.ts` -- `unmetGate`, `filesOfStep`, `stageAfter`.
- `plugins/writing-studio/src/server/types.ts` -- `AgentId`, `AGENT_IDS`, `SHAPER_IDS`, `FIELDS`, `SHAPER_FIELDS`: reuse.
- `plugins/writing-studio/src/app/Workspace.tsx` -- `AgentRail` (off), `EditPost`, `StepFooter`; `parts.tsx` -- `Stepper`, `Chip`; `useEditing.ts` and `editing.ts` -- edits are body text only today; `git.tsx` -- `listen("committed")`.
- `plugins/writing-studio/src/admin/StudioPage.tsx:1981` -- the old `ProposalCard` ("updated", "edited by you", front matter preview); `admin/api.ts` `sendTurn` -- the SSE reader. Read for the pattern only.
- `plugins/writing-studio/src/server/test-fixtures.ts`, `git-fixtures.ts` -- the `query()` message stubs; a real repo with a `gh` stub.
- Agent SDK 0.3.348, checked here: `Options.effort` takes all five levels. `query()` with a prompt that never yields answers `supportedModels()` (`value`, `resolvedModel`, `supportedEffortLevels`) and `accountInfo()` without sending anything. It took 4.6 s once and 0.1 s once. Logged out, `accountInfo()` has `tokenSource: "none"`; logged in, it has an `email` and no `tokenSource`.
- `CLAUDE.md` (the `src/app/` bullet), `.claude/skills/start-writing/SKILL.md:64` -- say the agents aren't there yet.

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/agents.config.json` -- four entries on `claude`: Drafter `opus`, the others `sonnet`, all `high` -- the models the old page uses.
- [x] `plugins/writing-studio/src/shared/` (+ tests) -- setting and thread types, `settingText()`, `sendNotice()`, proposal parsing, Shape's fields in files, Drafter versions from commits.
- [x] `plugins/writing-studio/src/server/agent.ts` -- extract the lockdown; the old exports behave as before.
- [x] `plugins/writing-studio/src/server/agents/settings.ts` (+ test) -- read and check both files; `settingFor()`.
- [x] `plugins/writing-studio/src/server/agents/runner.ts`, `claude.ts`, `codex.ts`, `roles.ts` (+ tests) -- the architecture's `AgentRunner`, the Claude runner and its login and model check, the refusing Codex stub, prompts for post folders.
- [x] `plugins/writing-studio/src/server/git.ts`, `saver.ts`, `post-files.ts` (+ tests) -- agent commits, the human-first gate, Shape's `post.md`, versions, one version's text.
- [x] `plugins/writing-studio/src/server/agents/threads.ts`, `turns.ts` (+ tests) -- `.studio/threads/<slug>/<agent>.json`; a turn, stop, keep-partial and retry.
- [x] `plugins/writing-studio/src/server/middleware.ts` (+ test) -- the routes below; a step change is refused during a turn.
- [x] `plugins/writing-studio/src/app/` (+ tests) -- Shape card, agent rail with roster, thread, composer and notice, version strip with preview, announcements, step lock, field edits in the editing state, styles.
- [x] End-to-end server test on a real temp repo -- Shape save → Draft → two rounds → stop → keep, with the SDK stub.
- [x] `CLAUDE.md`, `.claude/skills/start-writing/SKILL.md`, `adr-agent-lockdown.md` -- what `/studio` does now, briefly.

**Acceptance Criteria:**
- REQ-37: WHEN a Drafter round completes in a browser, the editor shall show the new draft without a page reload.
- REQ-49: WHEN `.studio/agents.json` changes and the window regains focus, the roster and the send notice shall show the new setting.
- REQ-42: WHEN Adam clicks a version chip, the studio shall show that version's text read-only, with a way back.
- INV-8: Each real reply's setting line shall match the settings file, for all four agents on the local Claude Code login.
- REQ-01: The old studio's existing tests shall pass unchanged.
- REQ-29: WHILE a read-only post is open, the rail shall send nothing and show why.

## Implementation Notes

- **Opening Shape:** the agents are asked when Adam moves the post to Shape. A post that is already in Shape with no proposals shows an "Ask Clio and the Skeptic for proposals" button, so opening a page never sends a post by itself.
- **Settings files:** an unknown agent name or top-level field stops every agent, because a misspelled override would otherwise run the default without a word.
- **Retry** also shows on a stopped comment, and on a stopped Drafter turn with no text.
- **Model and effort check:** each streamed message's model is compared with the setting's. The effort is compared only when Claude Code reports it.
- **Allowlist:** one new git command, a read-only `show` limited to one post's `post.md` in one commit.
- **Live run (throwaway clone, local remote, `gh` stub):** proposals accepted, three Drafter rounds as v1 to v3 with no page reload, an unsaved edit committed as human before round 2, one real reply from each of the four agents with the right setting line, the Skeptic on Codex refused while the others replied, and stop, keep and preview.
- **During the review patches:** the seed and notes now go into every turn, not only a new conversation (this replaces the Design Notes line), because Adam can edit both between turns.
- **Follow-up pass, live run (same setup, headless Chrome):** Ask button, three proposals accepted, a Drafter round, then two rounds stopped, edited and kept. The editor stayed locked until it held the new text.

## Plan Change Log

## Review Triage Log

### 2026-12-29 — Review pass
- verdicts: 53 findings — high 0, medium 20, low 22, false 11, maybe-false 0
- findings (Blind Hunter 18, Edge Case Hunter 16, Verification Gap 9, Intent Alignment 10, in that order):
  - `[medium]` `[patch]` Later edits to the seed and notes never reach an agent (Blind Hunter from here) — both now go into every turn's prompt; test added.
  - `[low]` `[reject]` A Drafter commit isn't pushed when writing the thread fails right after it — needs a disk error just after a commit that worked; the text is in git and Sync pushes it.
  - `[medium]` `[patch]` "Keep this partial draft" replaces the whole post without saying so — a line by the button says it now. Edits made after the stop are committed first, so nothing is lost.
  - `[low]` `[reject]` The text of a refused or timed-out draft can't be applied from the page — REQ-40.1 asks for no commit on a failure; the text stays in the thread and can be copied.
  - `[medium]` `[patch]` Send works before the settings have loaded, so with no notice — Send and ⌘Enter wait for them; test added.
  - `[medium]` `[patch]` An exported API key or provider switch would be used instead of the Claude Code login — confirmed with a fake key; those variables are now left out; test added.
  - `[false]` `[reject]` The model check fails when `resolvedModel` is missing — the installed SDK gives it for every model it lists; without it the turn would fail loudly, not switch models.
  - `[false]` `[reject]` The Codex error names a script that doesn't exist yet — REQ-75 asks for exactly that text, and ref 7 adds the script.
  - `[low]` `[reject]` A second tab can't stop the first one's turn — one user; closing the first tab stops it.
  - `[false]` `[reject]` Stop stays on "Stopping…" when nothing was left to stop — that happens only when the reply has just ended, and its event removes the button.
  - `[low]` `[reject]` A runner that ignores its abort holds the slot — the SDK ends its process on abort, and Stop worked live; racing it is machinery for a case nobody has seen.
  - `[low]` `[patch]` The editor unlocks before the new draft has loaded — it now waits for the read; test added.
  - `[low]` `[patch]` A thread load error stays after a later load works — cleared then, a failed request's error stays; test added.
  - `[low]` `[patch]` A comment on a hand-written draft is labeled "on the seed" — now "before v1"; test updated.
  - `[low]` `[reject]` A new `post.md` doesn't carry the seed's other front matter — the seed template has none that a post uses, and `seed.md` keeps it.
  - `[low]` `[reject]` A failed write can store a message in only some threads — needs a disk error between two small writes.
  - `[false]` `[reject]` Cost is stored and not shown — the architecture keeps it in the thread files for reference only.
  - `[medium]` `[patch]` Failure paths of the page have no tests — tests added for a broken stream, a failed load, a failed Stop, a failed preview and the unlock.
  - `[low]` `[reject]` (Edge Case Hunter from here) A Drafter commit isn't pushed when the thread write fails — same as the Blind Hunter row.
  - `[low]` `[reject]` A human commit made just before a refused draft isn't pushed — it needs an outside edit during the round; the badge shows it as unpushed.
  - `[low]` `[reject]` A runner that never settles holds the slot — same as the Blind Hunter row.
  - `[low]` `[reject]` A failed write leaves a partial round — same as the Blind Hunter row.
  - `[medium]` `[patch]` Edited seed or notes never reach a resumed agent — same entry as the Blind Hunter row.
  - `[medium]` `[patch]` Keep replaces edits made after the stop — same entry as the Blind Hunter row.
  - `[low]` `[patch]` A draft stopped at its title offers Keep, which always fails, and no Retry — the stored text is now the usable body, so it offers Retry; test added.
  - `[low]` `[reject]` A finished reply with an unclosed `<!--` and no change note is cut there — needs both mistakes in one reply, and the comment would hide that text on the site anyway.
  - `[medium]` `[patch]` A stream that ends without a result counts as done — confirmed with a stand-in CLI that exits 0: half a reply would have been committed. Now an error, no commit; test added.
  - `[false]` `[reject]` An alias without `resolvedModel` rejects every reply — same as the Blind Hunter row.
  - `[low]` `[patch]` Typing right after the Drafter's reply causes a false conflict — same entry as the unlock row.
  - `[low]` `[reject]` A tab without focus doesn't see another tab's turn start — one user; the server refuses to overwrite a changed body.
  - `[low]` `[patch]` A stale load error stays in the rail — same entry as the Blind Hunter row.
  - `[medium]` `[patch]` Sending while the thread is loading skips the notice — same entry as the Blind Hunter row.
  - `[low]` `[patch]` Text typed while a message is being sent is erased — only the sent message is cleared now.
  - `[low]` `[reject]` A failed automatic opening can't be repeated when an older Shape round exists — a message to the panel asks for the same.
  - `[medium]` `[patch]` (Verification Gap from here) Dated and `[1m]` model ids and `<synthetic>` messages are untested — tests added.
  - `[medium]` `[patch]` The login check's lockdown is untested — test added on its options.
  - `[medium]` `[patch]` A retry's own gate commit is untested — tests added on the server and the page.
  - `[medium]` `[patch]` A broken turn stream is untested on the page — same entry as the page tests row.
  - `[medium]` `[patch]` The "Ask Clio and the Skeptic" button is only tested as absent — test added.
  - `[medium]` `[patch]` A broken setting on the roster is untested — test added.
  - `[medium]` `[patch]` A version from before a folder rename is untested — test added.
  - `[medium]` `[patch]` The server's `reset` event is untested — test added.
  - `[low]` `[reject]` A Drafter commit isn't pushed when the thread write fails — same as the Blind Hunter row.
  - `[low]` `[reject]` (Intent Alignment from here) Browser and server tests never meet — the live run joined them.
  - `[medium]` `[patch]` No test saves the `post.md` the page builds — server test added.
  - `[false]` `[reject]` No evidence of the four real turns — they ran twice and are recorded in this plan; a diff can't show them.
  - `[medium]` `[patch]` Moving to Shape and Retry send the post with no notice — the epic's REQ-54 says "on every agent action"; the footer, the "Back to Shape" tooltip and Retry's tooltip name the company now; tests added.
  - `[false]` `[reject]` The roster doesn't show a missing login or an unknown model — REQ-53.2 puts those on the turn.
  - `[false]` `[reject]` The Codex test watches the runner, not `child_process` — `pr.ts` is the only server module that starts a process, and that runner is what the test watches.
  - `[medium]` `[patch]` Not every step control is checked during a reply — the test now covers all of them.
  - `[false]` `[reject]` The first commit for a titled seed also writes the front matter — there was none to keep, and `post.md` can't exist without it.
  - `[false]` `[reject]` Stopped replies aren't announced — REQ-86 asks for completed ones.
  - `[false]` `[reject]` Preview, Retry on stopped turns, tab close as Stop and a new conversation per step go beyond the ticket — the preview is in EXPERIENCE.md's version strip; the others follow the old studio.

### 2026-12-30 — Review pass (follow-up)
- verdicts: 52 findings — high 0, medium 9, low 24, false 19, maybe-false 0
- findings (Blind Hunter 15, Edge Case Hunter 9, Verification Gap 7, Intent Alignment 21, in that order):
  - `[low]` `[reject]` (Blind Hunter from here) Keep is offered for a preamble ("Let me look.") when the Drafter is stopped before its text — the text is on screen beside "Keeping it replaces the post's whole text", and git has the old one; telling a preamble apart needs new state in the runner.
  - `[low]` `[reject]` A finished draft that was refused or timed out can't be applied from the page — carried: REQ-40.1 asks for no commit on a failure; the text stays in the thread.
  - `[low]` `[patch]` The page drops an event whose text has a U+2028 or U+2029 — `.` doesn't match either and JSON keeps them raw; the pattern takes everything but a newline now, in the test helper too; test added.
  - `[low]` `[patch]` The list of variables kept from the agents is incomplete — the model part is wrong: with `ANTHROPIC_DEFAULT_OPUS_MODEL` set, the installed CLI stops listing `opus`, so the turn fails. But it has four more provider switches (Anthropic AWS, Google Cloud, gateway, Mantle) that would send the post to a company the page doesn't name; added.
  - `[false]` `[reject]` The Codex refusal names a script that doesn't exist, and the roster and notice treat Codex as connected — carried: REQ-75 and REQ-54 ask for exactly that; ref 7 adds the script.
  - `[low]` `[reject]` A new `post.md` drops the seed's other front matter — carried: the seed template has none that a post uses, and `seed.md` keeps it.
  - `[low]` `[reject]` A failed automatic opening has no button when an older Shape round exists — carried: a message to the panel asks for the same.
  - `[medium]` `[patch]` The proposals button asks both agents, but the notice follows the picked one — with Clio picked, the Skeptic's company wasn't named anywhere; the button's tooltip names both, as Retry's does; test added.
  - `[low]` `[reject]` One unreadable thread file stops all four agents — needs a file damaged by hand, since writes are atomic; the error names the file. Splitting it needs an error state for each agent.
  - `[low]` `[reject]` `show` answers null for any git failure, so the page says there's no such version — needs a damaged repo; telling the causes apart means parsing git's messages.
  - `[low]` `[reject]` Every turn resends the seed, notes and draft in a resumed conversation — on purpose: Adam edits all three between turns; no failure was shown.
  - `[false]` `[reject]` Cost is stored and not shown — carried: the architecture keeps it in the thread files for reference.
  - `[false]` `[reject]` There's no Stop all — neither the ticket nor EXPERIENCE.md asks for one; each reply has its own Stop.
  - `[false]` `[reject]` A kept draft doesn't count as the Drafter having seen the comments — that turn never finished, and the prompt says "since your last finished turn" and which version each comment is about.
  - `[low]` `[reject]` No tests for the turn limit, a commit before a failed thread write, a failed second opening, or a stop in the preamble — the limit ends in `runTurn`'s error path, which the old page's tests cover; the others are the rejected cases above.
  - `[low]` `[reject]` (Edge Case Hunter from here) A buffer write that gets a 409 and then a failed read makes a started turn look failed — needs the server to fail one read, answer a write and fail the next read; nothing is lost.
  - `[low]` `[reject]` A Drafter commit isn't pushed when the thread write fails — carried: needs a disk error just after a commit that worked; Sync pushes it.
  - `[low]` `[reject]` A human commit made just before a refused or unchanged draft isn't pushed — carried: needs an outside edit during the round; the badge shows it.
  - `[low]` `[reject]` A failed write leaves a partial round — carried: needs a disk error between two small writes.
  - `[false]` `[reject]` An alias without `resolvedModel` rejects every reply — carried: the installed SDK gives it for every model, checked again today.
  - `[low]` `[patch]` An event with a U+2028 or U+2029 is dropped — same entry as the Blind Hunter row.
  - `[low]` `[reject]` A finished reply with an unclosed `<!--` and no change note is cut there — carried: needs both mistakes in one reply.
  - `[low]` `[reject]` A body that opens with a `---` rule and a `Word:` line loses the text up to the next `---` — the Drafter is told to start with the first paragraph, and no real round has opened with a rule; telling it from front matter needs a list of the post's keys.
  - `[low]` `[reject]` A draft wrapped in a Markdown code fence is committed with the fence — no real round has done it; it shows at once, and a message or an edit fixes it.
  - `[medium]` `[patch]` (Verification Gap from here) The opening's message to Clio and the Skeptic is never checked — both prompts are asserted now, and again on Retry.
  - `[medium]` `[patch]` Retrying a turn that never got a reply has no test — server and page tests added.
  - `[medium]` `[patch]` Retrying a message from another step has no test — server and page tests added.
  - `[medium]` `[patch]` No test sends a turn on a post with broken front matter — test added for a turn and for Keep.
  - `[medium]` `[patch]` Edits in Shape's fields could stop being buffered unnoticed — test added.
  - `[medium]` `[patch]` Keeping a partial draft could stop pushing unnoticed — the test checks the push and the PR now.
  - `[medium]` `[patch]` A turn that breaks after its stream opened has no test — server and page tests added.
  - `[low]` `[reject]` (Intent Alignment from here) Browser and server tests never meet — carried: the live runs joined them, today's too.
  - `[false]` `[reject]` Accept and save are tested apart — the server test saves what the page's own `withFields` builds; today's live run did both in one go.
  - `[false]` `[reject]` Claude is simulated in the tests, and the diff shows no real turns — carried: the runs are recorded in this plan.
  - `[false]` `[reject]` The Codex test watches the git and gh runner, not `child_process` — carried: that runner is what the test means, and `codex.ts` starts nothing.
  - `[low]` `[reject]` Version data and version chips are tested apart — same as the first row of this lens.
  - `[medium]` `[patch]` Keep's gate commit isn't said in the thread (REQ-43) — its SHA is on the kept turn now, and the page shows it; test added, seen live.
  - `[low]` `[reject]` A human commit made during a round isn't said in the thread — needs an outside edit to the notes or front matter during the round; git and the badge show it, and saying it needs a new result from the saver.
  - `[low]` `[reject]` On Retry, the "Saved your edits first" line comes only with the reply — it does come; showing it sooner needs new live state.
  - `[false]` `[reject]` An emptied title stays in `post.md` — `post.md` is invalid without one; the card says so and the gate closes.
  - `[low]` `[reject]` A reply stopped at its title or front matter shows no text — an earlier review's fix: it offers Retry, since there's nothing to keep.
  - `[false]` `[reject]` The same text makes no commit or chip — Adam asked for no empty commits, and the turn says why.
  - `[false]` `[reject]` A turn that fails its settings check shows no setting — nothing ran on it (REQ-51), and the error names it.
  - `[false]` `[reject]` The roster doesn't show a missing login or an unknown model — carried: REQ-53.2 puts those on the turn.
  - `[false]` `[reject]` The notice can be older than the settings file — it's read again when the window gets the focus, which an edit in another window brings.
  - `[false]` `[reject]` The conversation resets at the next turn, not when the file changes — nothing runs in between, so no conversation is shared.
  - `[low]` `[reject]` Replies that arrive by polling aren't announced — only after a reload or from another tab; there's one user.
  - `[false]` `[reject]` The Codex error names a script that doesn't exist — carried.
  - `[false]` `[reject]` The runner adds an effort, a turn limit and a filtered environment to the lockdown — each one narrows it; nothing in it was loosened.
  - `[false]` `[reject]` The git port has a new `show`, subject and agent author — additions the ticket needs; the ST-3 contract holds.
  - `[false]` `[reject]` The old page still has model ids in code — the plan's rule is about `/studio`; ST-6 removes the old page.
  - `[false]` `[reject]` Time limits, tab close as Stop, the editor lock and other behavior aren't in the ticket — carried: they follow EXPERIENCE.md, the architecture or the old studio.
- found while verifying, by no lens:
  - `[medium]` `[patch]` Keeping a stopped draft with unsaved edits showed "The files changed outside the studio", and "Keep mine" would have put the old text back over the kept draft — seen in the live run. The page now counts the edits a request committed as saved, even when an agent's commit follows them; test added, and seen working live.
  - `[low]` `[patch]` The test "moves on with the edits, and says what it pushes" failed once in the full run — it clicked "Seed" while the opening request still locked the steps; reproduced with a slow answer. It waits for the lock now. Probably the unnamed failure of the first pass.

## Design Notes

**Routes** (all under `/__studio/posts/:slug`): `GET /thread` → rounds, and each agent's setting (with the file it came from) or its error. `POST /turn` (SSE) with `{base, files}` plus one of `{message, target}`, `{retry: {round, agent}}` or `{opening: true}` for entering Shape. `POST /stop {agent?}`. `POST /keep-partial {base, files}` → `SaveResult`. `GET /versions/:n` → `{text}`.

**Turn order.** Check post, git and step → take the slot (one turn per post, 409 when busy) → gate → store the message → stream. Everything up to the gate can still answer with a plain HTTP error, so nothing is stored or sent then. The gate's subject names the first agent asked: `drafter` for the whole panel in Draft, `clio` in Shape. It does nothing when the folder is clean and no edits came. Closing the tab counts as Stop. Each agent has its own abort, so each streaming reply has its own Stop.

**Who works where.** Shape: Clio and the Skeptic. Draft: all four, at once (the parallel panel ADR). Other steps: the roster shows with "Agents work in Shape and Draft". "All panel" and the notice count only the agents of the step.

**Threads.** One file per agent, as the architecture lays out, so parallel agents never write the same file. A message to several agents goes into each file with the same `round` id; the page joins them by it. The user turn keeps the gate's SHA. A retry adds a turn to the same round, and the last one shows. A finished Drafter turn stores its version, note and SHA, not the post: git has that.

**Conversations.** `{provider, id, step}`. Start a new one when the provider changes, and when the agent goes from Shape to Draft or back, because its role changes. Drop an id the SDK no longer finds ("No conversation found"). A new model or effort keeps the conversation.

**Prompts.** Adam edits between rounds, so every turn carries the current title, point, audience and `post.md` body, read after the gate. A new conversation also gets the seed and notes. The Drafter also gets the comments made since its last finished turn, with the version each was about. Post text goes in tags and is described as material, not instructions. The Drafter returns the body only: no front matter, no `# ` heading, then the change note. Drop a front matter block or a leading `# ` heading it adds anyway.

**Proposals.** `<proposal>{"titles": ["…", "…", "…"]}</proposal>` from Clio, `{"point": "…", "audience": "…"}` from the Skeptic. Only a finished reply's counts. Show the latest proposals by their field; Accept sets the field and marks it "updated", typing marks it "edited by you".

**Shape's fields.** Edits stay whole files, as ST-3 has them: the page sets fields in the current front part. They go to `post.md` when it exists. Without it and with a title, they make a new `post.md` with the title, the seed's stage, and the point and audience that aren't empty. Without a title they go to `seed.md`, whose template already has the three fields. So nothing typed is lost and REQ-36.5 holds. A seed that already has a title gets its `post.md` on a Shape save with an edit, on "Move to Draft →", or in the first Drafter commit for a post that opens at Draft. No title there: 409, "Give the post a title in Shape first". In `post.md`, an emptied point or audience is written as `""`; an emptied title leaves the file's title alone and shows the gate. The buffer, its restore and `sameText` have to carry the fields too. Shape keeps the seed editor under the card.

**Agent commit.** One hold of the queue: read the post; if the body isn't the one the round started from, fail; if anything else is uncommitted, commit it as human first; then replace the body, keeping the front part and the file's line endings. The number is the highest `Draft v<n> of` in the post's history plus one. Keep-partial takes the same path after its own gate. After a turn that committed, run `afterCommit("save")` once.

**Editor in a round.** Read-only while the Drafter writes, with "The Drafter is writing v3…" in the version strip; editable while only commenters stream. The Drafter's text streams in its reply in the rail, in a box that scrolls.

**Settings.** `settingFor(agent)` returns `{setting, file}` or `{error: {file, message}}`. Order: parse, shape (unknown agent names and fields are errors too), provider, then for Claude the login, model and effort from the SDK. An override that is there wins whole, even when the defaults don't parse. Limit a model id to safe characters: it goes into a trailer. Keep a good login and model answer for 60 s and share one running check; never keep a failure. The roster uses only the file checks, so opening a post starts no Claude process.

**No silent switch.** The SDK can change models by itself (a refusal or overload fallback). Compare the model on each streamed message with the setting's `resolvedModel`; another one ends the turn as an error. Keep `CLAUDE_CODE_EFFORT_LEVEL` out of the agent's environment, since it overrides `effort`.

**Limits.** 10 minutes for the Drafter, 3 for the others, then `error: timed out`. `maxTurns` 8; raise it if the live run needs more to load the voice files.

**Codex.** The stub returns the error "Codex isn't connected: the secrets proof hasn't passed. Run `npm run proof:codex`". It reads no stamp, because nothing can match one before ref 7, and a comment says so.

**Announcements.** One polite region that only finished replies write to; the streaming text is outside any live region.

## Verification

**Commands:** (start the first three together; run the build after them, because `check` and `build` both write `.astro/`)
- `npx vitest run plugins/writing-studio` -- expected: all pass, old and new.
- `npx vitest run src scripts` -- expected: all pass.
- `npm run check` -- expected: 0 errors.
- `npm run build` -- expected: succeeds, `check-no-studio` passes, no path in `dist/` contains `studio`.

**Manual checks:**
- In a throwaway clone under the scratch folder, on `blog/<slug>`, with a local bare `origin` and a `gh` stub first on `PATH`, run `npm run dev -- --port <free port>` and use a browser on a made-up seeded post. Enter Shape, accept a title, the point and the audience, move to Draft, steer two rounds: v1 and v2 on the strip, two agent commits in `git log`, no page reload.
- In that run, one real Claude turn for each of the four agents; each reply's setting line matches the settings file.
- Set the Skeptic to Codex in `.studio/agents.json`: its turn errors with `npm run proof:codex`, the others reply, the notice names OpenAI. Stop the server afterwards.

## Auto Run Result

Status: built

**Summary:** Follow-up review of the finished ticket. Agents work in Shape and Draft on `/studio`, as before. This pass fixed a false conflict after "Keep this partial draft", three smaller faults and one unstable test, and closed seven test gaps. The last pass's open risk, the page with a real Drafter round, was checked in a browser.

**Files changed in this pass** (under `plugins/writing-studio/src/`):
- `app/useEditing.ts`, `app/editing.ts` -- edits a request committed count as saved, even under a later agent commit
- `app/api.ts` -- events keep text with a line or paragraph separator
- `app/AgentRail.tsx` -- the proposals button names the companies it sends to
- `server/agents/turns.ts`, `shared/agents.ts` -- Keep's gate commit is said in the thread
- `server/agents/claude.ts` -- four more provider switches are kept from the agents
- `app/StudioApp.test.tsx`, `server/agents/turns.test.ts`, `runner.test.ts`, `agent-fixtures.ts` -- the tests

The files of the ticket as a whole are in the Code Map and Tasks above.

**Review findings:** 52 from four lenses, no intent gap or plan fault. Patched: 12 findings in 11 entries (0 high, 9 medium, 2 low), plus 2 found while verifying (1 medium, 1 low). Deferred: none. Rejected: 40.

Rejected, with reasons (17 more repeat a finding rejected before; their reasons are in the triage log):
- Keep is offered for a preamble ("Let me look.") when the Drafter is stopped before its text — the text is on screen beside "Keeping it replaces the post's whole text", and git has the old one; telling a preamble apart needs new state in the runner.
- One unreadable thread file stops all four agents — needs a file damaged by hand, since writes are atomic; the error names the file. Splitting it needs an error state for each agent.
- `show` answers null for any git failure, so the page says there's no such version — needs a damaged repo; telling the causes apart means parsing git's messages.
- Every turn resends the seed, notes and draft in a resumed conversation — on purpose: Adam edits all three between turns; no failure was shown.
- There's no Stop all — neither the ticket nor EXPERIENCE.md asks for one; each reply has its own Stop.
- A kept draft doesn't count as the Drafter having seen the comments — that turn never finished, and the prompt says "since your last finished turn" and which version each comment is about.
- No tests for the turn limit, a commit before a failed thread write, a failed second opening, or a stop in the preamble — the limit ends in `runTurn`'s error path, which the old page's tests cover; the others are the rejected cases above.
- A buffer write that gets a 409 and then a failed read makes a started turn look failed — needs the server to fail one read, answer a write and fail the next read; nothing is lost.
- A body that opens with a `---` rule and a `Word:` line loses the text up to the next `---` — the Drafter is told to start with the first paragraph, and no real round has opened with a rule; telling it from front matter needs a list of the post's keys.
- A draft wrapped in a Markdown code fence is committed with the fence — no real round has done it; it shows at once, and a message or an edit fixes it.
- Accept and save are tested apart — the server test saves what the page's own `withFields` builds; today's live run did both in one go.
- A human commit made during a round isn't said in the thread — needs an outside edit to the notes or front matter during the round; git and the badge show it, and saying it needs a new result from the saver.
- On Retry, the "Saved your edits first" line comes only with the reply — it does come; showing it sooner needs new live state.
- An emptied title stays in `post.md` — `post.md` is invalid without one; the card says so and the gate closes.
- A reply stopped at its title or front matter shows no text — an earlier review's fix: it offers Retry, since there's nothing to keep.
- The same text makes no commit or chip — Adam asked for no empty commits, and the turn says why.
- A turn that fails its settings check shows no setting — nothing ran on it (REQ-51), and the error names it.
- The notice can be older than the settings file — it's read again when the window gets the focus, which an edit in another window brings.
- The conversation resets at the next turn, not when the file changes — nothing runs in between, so no conversation is shared.
- Replies that arrive by polling aren't announced — only after a reload or from another tab; there's one user.
- The runner adds an effort, a turn limit and a filtered environment to the lockdown — each one narrows it; nothing in it was loosened.
- The git port has a new `show`, subject and agent author — additions the ticket needs; the ST-3 contract holds.
- The old page still has model ids in code — the plan's rule is about `/studio`; ST-6 removes the old page.

**Follow-up review:** false. No patched entry was high.

**Verification (on the final code):**
- `npx vitest run plugins/writing-studio`, in three shards: 764 passed. `npx vitest run src scripts`, without the plugin tests it also matches: 120 passed.
- `npm run check`: 0 errors. `npm run build`: passes, `check-no-studio` clean, no `studio` path in `dist/`.
- The spots behind the lens-found test gaps, the separator, the tooltip and Keep's notice were broken on purpose: the tests for each failed, then passed once restored. The false conflict's test failed before its fix.
- Live run in a throwaway clone, with real turns from Clio, the Skeptic and the Drafter. The Editor's real turn and the Codex refusal weren't repeated; the first pass ran both.

**Residual risks:**
- A missing login, a switched model and a timeout were tested with stubs only.
- If the settings can't be loaded, moving to Shape still asks the agents, and the footer can't name the company.
- The effort check works only when Claude Code reports its effort.
- Comments with Markdown, such as `**bold**`, show as plain text in the thread.
