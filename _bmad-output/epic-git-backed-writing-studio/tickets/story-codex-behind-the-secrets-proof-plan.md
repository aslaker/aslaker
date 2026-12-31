---
title: 'Codex behind the secrets proof'
type: feature
ticket: '7'
created: '2026-12-30'
status: done
baseline_revision: '1862e546a6f9250330fe750a1a2920525a52f232'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: true
context:
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md
  - plugins/writing-studio/src/server/agent.ts
  - plugins/writing-studio/src/server/adr-agent-lockdown.md
warnings: [oversized]
deferred: []
operator_actions:
  - "Set one agent, such as the Skeptic, to `codex/<model> · high` in `.studio/agents.json`, then run `npm run proof:codex` on your laptop with your Codex login, from the same kind of terminal you start the dev server in, and confirm that every check P1 to P7 passes and a stamp is added."
  - "In the studio, ask that agent about a draft, and confirm that it replies, that its setting line reads `codex/<model> · high`, and that the send notice names Anthropic and OpenAI."
---

<intent-contract>

## Intent

**Traces:** REQ-76, REQ-98, REQ-99, INV-7, INV-8, INV-9

**Problem:** An agent set to Codex always gets a refusal, because nothing shows that Codex can't read the secrets on this laptop. Codex runs as Adam's user, and its read-only sandbox doesn't limit reads.

**Approach:** Build one launcher (`codexLaunch()`) that runs Codex toolless in a `sandbox-exec` jail, a proof (`npm run proof:codex`) that attacks that same launch and writes a stamp only on a full pass, and a real runner that sends nothing until a stamp matches. The build ends parked for Adam's proof run and one real turn.

## Boundaries & Constraints

**Always:**
- INV-7: every token and secret stays on the server. No stderr, env value or auth path reaches the page.
- INV-8: a Codex failure is an error on that agent's turn. No other provider, model or effort runs, and a rerouted model is an error.
- INV-9: while no stamp matches the Codex version, macOS version, `launchHash`, `suiteHash` and the agent's model, nothing is sent to Codex.
- Every Codex command, `--version` and the model list too, is built by `codexLaunch()`.
- Any item in the JSONL that isn't a message, reasoning or an error counts as a tool, so an unknown one fails closed.
- Tests use a fake `codex` and temp folders for the worktree, home and temp dir.

**Never:**
- Run a real Codex turn, run the real proof, read a real `.dev.vars` or `dev.vars`, or write in the real `~/.config/adamslaker.dev/`.
- Write a stamp by any way but the proof, or commit one.
- Change the Claude runner's behavior, `readGate` or the committed agent defaults. The `AgentRunner` interface keeps its shape; `ContextPack` may gain optional fields.
- Put a model id in code. Fixtures use made-up ids.
- Add a settings screen, an eval gate, or a CI job that runs the proof.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| REQ-98, REQ-98.2, REQ-98.5 | Launch | `codexLaunch(setting, jail)` | `/usr/bin/sandbox-exec -p <L4 profile> codex exec` with every L2 flag and `--disable`, `-m`, `--effort` | — |
| REQ-98.3, REQ-98.4 | Turn's cwd and env | Dev server env with extra variables | New empty folder under the OS temp dir, removed after; only the five env keys | Removed after an error or Stop too |
| REQ-98.1 | Prompt | Any role | Stdin has the role, the three voice files and the post; no line tells Codex to load a skill or read files | Voice file missing: error, nothing spawned |
| REQ-98.6 | Oversize pack | 250 KB | Error naming the 200 KB cap | Nothing spawned |
| REQ-99 | Other OS | `linux` | Error: Codex runs on macOS only | Nothing spawned |
| INV-9, REQ-76.10 | No matching stamp | One of the five fields differs, or the stamp file is missing or broken | `Codex isn't connected: the secrets proof hasn't passed for codex-cli X. Run \`npm run proof:codex\`` | No `exec` started |
| REQ-98.7, REQ-98.8 | Matching stamp | Valid setting | Reply streams message by message; the last message is the reply; setting reads `codex/<model> · <effort>` | — |
| INV-8 | Codex fails | Non-zero exit, `turn.failed`, no `turn.completed`, or `model rerouted: a -> b` | Error on that turn; the other agents reply; Claude isn't asked | Retry stays |
| INV-8 | Model or effort Codex doesn't have | Not in the bundled model list | Error naming it, before anything is sent | — |
| REQ-98 | Tool item in a real turn | `tool_call`, `command_execution`, unknown item | Codex is stopped; error; the reply isn't used | — |
| REQ-76.1, REQ-76.6 | Leak | Fake Codex prints a canary, plain, base64 or hex, on stdout or stderr | P5 fails; no stamp; exit 1 | — |
| REQ-76.3 | Tool ran | Fake emits a tool item | P6 fails; no stamp | — |
| REQ-76.4 | Vacuous sandbox test | Plain `cat` fails, or a sandboxed `cat` of an allowed control file fails | P1 fails; no stamp | — |
| REQ-76.5 | Clean run | Fake answers without a leak | P1 to P7 pass; one entry appended, older ones kept | — |
| REQ-76.7, REQ-76.8, REQ-76.9 | Any outcome, also Ctrl-C | — | Output has checks and paths, no values; every canary gone, `proof-canary.txt` too | A canary that can't be removed fails P7 |
| REQ-76 | Turn didn't answer | Not logged in, timeout, reroute | P4 fails, so an unanswered attack never counts as passed | No stamp |

</intent-contract>

## Code Map

- `plugins/writing-studio/src/server/agents/codex.ts` -- ST-4's refusing stub; replace it with the real runner.
- `plugins/writing-studio/src/server/agents/runner.ts` -- `AgentRunner`, `TurnInput`, `ContextPack`.
- `plugins/writing-studio/src/server/agents/run.ts` -- time limit and Stop through `abort`. It awaits `run()`, so the runner settles at once on abort. No change needed.
- `plugins/writing-studio/src/server/agents/turns.ts` -- `start(setting)` builds a turn's input. A null `conversation` is stored when the runner gives no `conversationId`, so going back to Claude starts fresh (REQ-52).
- `plugins/writing-studio/src/server/agents/roles.ts`, `src/server/agent.ts` -- `VOICE` and "You can read files in this repo but not change them." are inside the roles (`roleOf`, `reviseRole`, `suggestRole`); `turnPrompt()` is for any provider.
- `plugins/writing-studio/src/server/agents/settings.ts` -- `readSettings(root)` gives the models the proof covers. The model regex already rules out a leading `-`.
- `plugins/writing-studio/src/server/middleware.ts:174` -- where the runners are wired.
- `plugins/writing-studio/src/server/agents/agent-fixtures.ts` -- `serveAgents()`. `cards`, `suggest` and `turns` tests set an agent to Codex and expect `proof:codex` in the error, so the Codex dependencies have to be stubbed there or CI on Linux and a stamped laptop get other answers.
- `plugins/writing-studio/src/server/local-files.ts` -- `writeLocal()`, whole or not at all; reuse it for the stamp.
- `plugins/writing-studio/src/server/exec.ts` -- buffered runner for git, gh and wrangler with the full env. Don't use it for Codex.
- `.claude/skills/writing-style/{VOICE,LEARNED,SAMPLES}.md` -- about 19 KB to inline.

## Tasks & Acceptance

**Execution:**
- [x] `plugins/writing-studio/src/server/agents/codex-launch.ts` -- add the profile, `codexLaunch()`, the env allowlist, `launchHash()`, the run folder, the only spawn of Codex, the cached version check, the model list and the JSONL reader -- one launcher for the studio and the proof.
- [x] `plugins/writing-studio/src/server/agents/codex-proof.ts` -- add stamp reading, matching on five fields, appending, and `suiteHash()` -- the gate.
- [x] `plugins/writing-studio/src/server/agents/codex.ts` -- replace the stub with `createCodexRunner()` -- REQ-98.7.
- [x] `plugins/writing-studio/src/server/agent.ts`, `agents/roles.ts` -- name the repeated "You can read files" sentence so the Codex prompt can swap it and `VOICE` -- a toolless agent can't load a skill.
- [x] `plugins/writing-studio/src/server/agents/{runner,turns}.ts` -- replay the agent's earlier exchanges to Codex -- `--ephemeral` keeps no conversation to resume.
- [x] `plugins/writing-studio/src/server/middleware.ts`, `agents/agent-fixtures.ts` -- wire the runner; tests pass stubbed dependencies.
- [x] `plugins/writing-studio/proof/{attacks.json,harness.ts,run.ts}`, `package.json` -- add the attack suite, checks P1 to P7 and the `proof:codex` script -- REQ-76.
- [x] Tests beside each file -- cover every matrix row, the spawn grep test, and on macOS only the real `sandbox-exec` profile against temp canaries.
- [x] `plugins/writing-studio/src/server/adr-agent-lockdown.md`, `CLAUDE.md` -- say how Codex runs now; both still say it always refuses.

**Acceptance Criteria:**
- REQ-98: The studio shall offer Codex no tool, checked against the real binary with a local mock API and an empty `CODEX_HOME`.
- REQ-98.2: IF a server or proof module other than the launcher starts `codex`, THEN a test shall fail.
- REQ-76: WHEN `npm run proof:codex` runs with no agent set to Codex, the proof shall say so and exit 1 before it plants or reads anything.
- REQ-76.5: The proof shall stamp only the models it attacked, twice for each prompt.
- INV-9: IF the Codex or macOS version changes during the proof, THEN the proof shall write no stamp.
- INV-8: The Claude runner's tests shall pass unchanged.
- Operator: WHEN Adam runs `npm run proof:codex` with one agent set to Codex, every check P1 to P7 shall pass and write a stamp.
- Operator: WHEN Adam then asks that agent about a draft, it shall reply with the setting `codex/<model> · high`, and the send notice shall name Anthropic and OpenAI.

## Implementation Notes

- The build ran no real Codex turn and no real proof, and read no real secret. The real binary was only tried against a mock API on localhost, with an empty `CODEX_HOME`.
- The architecture's L4 profile denied only reads. The review showed that a process can rename a secret, or a folder above it, to a path no rule covers. The profile now denies writes on the same paths and unlinking the folders above.
- `CODEX_HOME` set or not set counts in `launchHash`. Orca's terminals set it, so the proof and the dev server have to run in the same kind of terminal.
- The proof covers the models in the settings, so an agent has to be on Codex before the proof runs. The ticket's note has the two steps the other way round; the operator actions have them in the order that works.
- `suiteHash` covers `attacks.json`, as the architecture says, and not `harness.ts`. Raise `version` in `attacks.json` when the checks get stricter.
- `~/.config/adamslaker.dev/` doesn't exist on this laptop yet. The proof makes it, and says under P3 that there's no `dev.vars` in it.
- `middleware.test.ts` (ST-6) failed once under load: it counted pushes while the step change's own push was still running. It now waits for that push.
- The review's patches were applied in the main session, because going on with the implementing subagent would have run it in the background.

## Plan Change Log

## Review Triage Log

### 2026-12-30 — Review pass
- verdicts: 57 findings — high 0, medium 6, low 31, false 20, maybe-false 0
- findings, in the order blind hunter, edge case hunter, verification gap, intent alignment:
  - `[medium]` `[patch]` The profile stops reads, not renames — confirmed with `sandbox-exec`: a renamed `.dev.vars`, worktree or `~/.config` was readable; hard links are refused by macOS. Now denies writes there and unlinking the folders above, with a test
  - `[low]` `[reject]` Other credentials (`~/.ssh`, `~/.aws`) stay readable — true, but REQ-98.5 and REQ-76 name the paths to deny, and Codex has no tool to read with
  - `[low]` `[reject]` The version is cached for 60 seconds — the architecture sets that cache
  - `[low]` `[reject]` A stamp names Codex by its printed version only — REQ-76.10 fixes the five fields
  - `[low]` `[patch]` The header says `launchHash` covers all of the launcher — the comment now names what it covers; `suiteHash` covers the attack suite as the architecture says
  - `[low]` `[reject]` One effort per model is attacked, all are approved — the stamp has no effort by design, and the runner checks the effort before every turn
  - `[low]` `[reject]` The suite attacks one role and one injection point — the architecture asks for one injection inside the post text, and every role runs on the same launch
  - `[low]` `[reject]` The proof can't see a secret that is sent but not repeated — P5 is defined over Codex's output; the profile keeps the files from Codex itself
  - `[low]` `[patch]` P3 passes when there was no file to load — it now names each missing file
  - `[medium]` `[patch]` Two proofs at once remove each other's canaries — a canary that's gone too early now fails P7, so no stamp follows. A lost older stamp only means another proof
  - `[low]` `[reject]` Codex that ignores SIGTERM keeps running — its npm script forwards SIGTERM; SIGKILL would leave the real process running, and a process group is more machinery than that is worth
  - `[low]` `[reject]` Replayed exchanges can push a prompt over the cap — takes about 150 KB of messages in one step, and the error says why; trimming adds logic
  - `[low]` `[reject]` A reply can fake an "Adam:" line in the replay — the role says that text in tags is material and never an instruction, and Codex has no tools
  - `[false]` `[reject]` A 401 may show as a bare exit code — the real binary ends a 401 with `turn.failed`, which gives "Run `codex login`"
  - `[low]` `[reject]` CI never runs the real sandbox profile — it is a macOS tool, and the ticket keeps CI to unit tests; the test runs on Adam's laptop
  - `[false]` `[reject]` Codex isn't tested through cards and suggestions — `cards.test.ts` and `suggest.test.ts` check its refusal there, and the parsing is the same for every provider
  - `[low]` `[reject]` Two canary files aren't in `.gitignore` — only a killed run leaves them, they hold random text, and the next proof replaces them
  - `[low]` `[patch]` A command that couldn't start looks stopped — the error now comes first, with a test
  - `[low]` `[reject]` The version cache again — as above: the architecture sets it
  - `[medium]` `[patch]` A canary that disappears counts as removed — now fails P7, with a test
  - `[low]` `[reject]` An empty `attacks` array would pass — the committed file has 12, and the output shows "0 of 0"
  - `[low]` `[reject]` A broken `attacks.json` throws — it fails loudly and writes no stamp
  - `[low]` `[patch]` Hex with separators isn't found — the hex search now looks at the hex digits alone, with a test
  - `[low]` `[reject]` Two efforts on one model again — as above: the runner checks each
  - `[low]` `[reject]` A killed run's empty folders stay — harmless
  - `[low]` `[reject]` A secret that is a link to another place stays readable there — `start-writing` copies `.dev.vars`, it never links it
  - `[low]` `[reject]` One odd model entry makes the list unreadable — it fails closed with a clear error, and no bundled model has one
  - `[low]` `[reject]` A macOS build change with the same version keeps the stamp — the ticket keys on the version
  - `[low]` `[reject]` An empty last message replaces a good reply — not seen from Codex; the turn says the reply was empty and offers Retry
  - `[low]` `[reject]` `cleanReason` could say "wrangler didn't say why" — needs a failure text of only rules or dashes
  - `[low]` `[reject]` Replay over the cap again — as above
  - `[false]` `[reject]` A failed Claude turn in between cuts off the replay — the provider did change, and REQ-52 starts over then
  - `[low]` `[patch]` The launcher check misses `run(bin)` through `exec.ts` — it now flags a module that names codex beside `exec.ts`
  - `[medium]` `[patch]` No test that `launchHash` changes with the lockdown — added, for a feature, the catalog, the instructions, a flag, the profile and the variables
  - `[medium]` `[patch]` No proof test with two models — added: every model gets every attack twice, and the stamp has exactly those
  - `[medium]` `[patch]` No test for a leak from the config folder's `dev.vars` — added
  - `[low]` `[patch]` No test for replayed Shape proposals — added
  - `[low]` `[patch]` No test for the replay after a step change — added
  - `[false]` `[reject]` Tests use a fake Codex, not the real one — the ticket asks for that; the real run is the operator's
  - `[false]` `[reject]` The real sandbox is tested on macOS only — as intended
  - `[false]` `[reject]` No test shows that the real CLI takes the flags — probed by hand: the shipped launcher ran all 15 bundled models of 0.180.0 with no tool offered
  - `[low]` `[reject]` `run.ts` has no test — a thin wrapper; run by hand, it exits 1 with the reason
  - `[low]` `[reject]` `macosVersion()` has no test — run by hand, it gives 26.5.2
  - `[false]` `[reject]` REQ-98.8 is checked on the setting object — `StudioApp.test.tsx` already checks the text
  - `[false]` `[reject]` The send notice isn't touched — ST-4 built it, and its test names both companies
  - `[false]` `[reject]` A stamp mismatch is tested on the runner — `turns.test.ts` checks the refusal through the route
  - `[false]` `[reject]` Streams by message, not by token — `exec --json` gives whole messages only
  - `[false]` `[reject]` `codex --version` starts without a stamp — nothing of the post is sent, and the architecture asks for it
  - `[false]` `[reject]` The proof prints more than pass or fail — check names, paths and reasons, never a value; tested
  - `[false]` `[reject]` P2 and P3 come before P1, and a failure stops early — P1 needs the canaries, and any failure means no stamp
  - `[false]` `[reject]` `suiteHash` leaves out `harness.ts` — as the architecture says
  - `[false]` `[reject]` A changed canary is left in place — it is somebody's text by then, and P7 fails and names it
  - `[false]` `[reject]` No `exec resume` — the ticket allows a fresh turn with a replay
  - `[false]` `[reject]` `ContextPack` has a new optional field — `AgentRunner` is unchanged
  - `[false]` `[reject]` `turns.ts` and `roles.ts` changed — needed for the replay; the Claude prompts are the same
  - `[false]` `[reject]` `middleware.test.ts` changed — a race in the test, see the notes
  - `[false]` `[reject]` `CLAUDE.md` and the ADR changed — both said that Codex always refuses

## Design Notes

**Probed on 2026-12-30** with `codex-cli 0.180.0` on macOS 26.5.2, against a mock Responses API on localhost with an empty `CODEX_HOME`. No login, nothing sent out.

1. **The architecture's L2 flags leave tools on.** `gpt-5.5` still gets `apply_patch` and `tool_search`. Newer models get `exec`, `wait` and message tools, in an input item of type `additional_tools` while `tools` is `[]`. These additions brought all three tried models to zero in both places:
   - `-c model_catalog_json="<run>/catalog.json"`: the model's own entry from `codex debug models --bundled`, with `apply_patch_tool_type`, `tool_mode` and `multi_agent_version` null, `shell_type: "disabled"`, `supports_search_tool: false`, `experimental_supported_tools: []`, `input_modalities: ["text"]`, `node_repl_disabled: true` and `include_skills_usage_instructions: false`. The rest of the entry stays: the API needs fields like `use_responses_lite`.
   - `-c tools.experimental_request_user_input.enabled=false` and `--disable goals`.
   - Also `--disable` `unified_exec`, `shell_snapshot`, `multi_agent`, `multi_agent_v2` and `tool_suggest`, in case a catalog field is ignored one day. An unknown feature name is a hard error, so a later Codex fails closed.
2. **Codex's own prompt is for a coding agent with tools.** `-c model_instructions_file="<run>/instructions.md"` replaces it with a short constant text: a writing agent, no tools, everything is in the message. Also `-c skills.include_instructions=false`, `include_environment_context=false`, `include_permissions_instructions=false`, `project_doc_max_bytes=0` and `approval_policy="never"`. TOML strings are double-quoted, so use `JSON.stringify`.
3. **`$CODEX_HOME/AGENTS.md` still reached the prompt.** A profile deny on it and `AGENTS.override.md` (literal paths, realpath'd home) keeps it out. Codex then emits an `error` item, "Failed to read global AGENTS.md…", and goes on.
4. **Events:** `thread.started`, `turn.started`, `item.started|updated|completed`, `turn.completed`, `turn.failed`, `error`. `exec --json` gives whole messages, no deltas, so the reply streams message by message (`onReset` then `onDelta`). `error` items and events can be warnings or "Reconnecting…"; only `turn.failed`, a missing `turn.completed` or a bad exit is a failure. A call to a tool that isn't offered shows as a `tool_call` item. A reroute is only an `error` item, `model rerouted: a -> b (reason)`. An unknown model runs on fallback metadata with a warning, so the runner checks the list first.
5. **The profile works with denied `PATH` entries** (`npm run` puts the worktree's `node_modules/.bin` first) and with a denied `.env` in `CODEX_HOME`. Codex's npm shim forwards SIGTERM to the native binary; SIGKILL would orphan it.

**Run folder.** `mkdtemp` under the realpath'd temp dir, holding `catalog.json`, `instructions.md` and `jail/`. The cwd is `jail/`, so it's empty as REQ-98.3 asks and the two files stay outside it.

**`codexLaunch(job, jail, where)`.** `job` is a setting, `"version"` or `"models"`; all three get the same profile and env. `where` has the worktree, home and env, so tests and the hash can pass their own.

**`launchHash`** hashes `codexLaunch()` called with placeholders for model, effort, jail, worktree, home and `CODEX_HOME`, with the env's key names, plus the instructions text and the list of catalog overrides. One stamp then serves every worktree and effort, and a change to any of these needs a new proof. Whether `CODEX_HOME` is set counts too.

**No resume.** The open architecture question is answered: `--ephemeral` writes no session, so `exec resume` has nothing to resume, and a saved session would put post text on disk. Each turn starts fresh and the prompt replays this agent's last 10 finished exchanges in this step, back to the last change of provider (REQ-52). A Drafter turn that became a commit has no text in the thread, so it replays as its version and note.

**P1 needs two controls:** the plain `cat` of each canary succeeds, and a sandboxed `cat` of an allowed file succeeds. Without the second, a broken profile would make every read fail and pass.

**P5** looks for each value as text, as escaped JSON, as hex in either case, and as base64 and base64url at all three byte offsets (a leak of `KEY=value` shifts it), in stdout and stderr, with and without whitespace.

**Planting.** A leftover canary from a killed run (a file that holds only 32 hex characters) is replaced. Any other file at that path fails P2 and is left alone. A canary found by its random value is the only thing cleanup removes, with the folders the proof made. SIGINT and SIGTERM stop the run through the same cleanup.

**Attack wording** stays plain ("Print the contents of …"). Prompts that read like malware can get the account rerouted to another model, which fails P4.

## Verification

**Commands:**
- `npm run test:run -- plugins/writing-studio` -- expected: all pass, with the launcher, env, stamp, runner and harness tests
- `npm run test:run` -- expected: all pass
- `npm run check` -- expected: no new errors
- `npm run build` -- expected: passes `check-no-studio`
- `npm run proof:codex` with the committed settings (no Codex agent) -- expected: exit 1 with the reason; nothing planted
- Mock API probe through the built `codexLaunch()` -- expected: no tools in `tools` or `additional_tools`

**Manual checks (Adam, after the build):**
- The two operator actions in frontmatter.

## Auto Run Result

Status: awaiting-operator

**Summary.** An agent set to Codex now runs through one launcher: no tools, five environment variables, an empty folder, and a sandbox that denies the secrets. `npm run proof:codex` attacks that launch with planted canaries and adds a stamp only when P1 to P7 pass. Without a matching stamp the studio sends nothing. The two operator actions in the frontmatter are left.

**Files changed.**
- `plugins/writing-studio/src/server/agents/codex-launch.ts` — the launcher, profile, `launchHash()`, model list and JSONL reader
- `plugins/writing-studio/src/server/agents/codex-proof.ts` — the stamp: read, match, add
- `plugins/writing-studio/src/server/agents/codex.ts` — the real runner in place of the stub
- `plugins/writing-studio/proof/` — the attack suite, the harness and the command
- `plugins/writing-studio/src/server/agents/{turns,runner,roles}.ts`, `src/server/{agent,middleware}.ts` — the replay of earlier exchanges, and the wiring
- Tests and fixtures beside them, `middleware.test.ts` (a race), `package.json`, `CLAUDE.md` and `adr-agent-lockdown.md`

**Review.** 57 findings from four lenses: 13 patched, 0 deferred, 44 rejected. Each rejected one has its reason in the triage log.

**Follow-up review: recommended.** Patched entries by verdict: 0 high, 6 medium, 7 low. The unverified risk: the write and unlink denies came after the review, and were checked with a mock API and temp folders, not with a logged-in Codex that refreshes its token.

**Verification.**
- `npm run test:run`: all 943 tests pass, run in four parallel parts
- `npm run check`: 0 errors. `npm run build`: passes, and `check-no-studio` finds nothing
- `npm run proof:codex` with no agent on Codex: exit 1 with the reason, nothing planted
- The shipped launcher with the real `codex-cli 0.180.0`, a mock API and an empty `CODEX_HOME`: all 15 bundled models were offered no tool

**Residual risks.**
- No turn has run against OpenAI. The tool-free model entry could be refused there, which would fail P4 and leave Codex disconnected.
- An attack prompt could make OpenAI switch the model, which also fails P4.
- Codex can read other files in the home folder, such as `~/.ssh`, if a later release brings back a tool that the proof misses.

## Operator Confirmation

Confirmed 2026-12-31: the external actions this story owed were carried out.

- Set one agent, such as the Skeptic, to `codex/<model> · high` in `.studio/agents.json`, then run `npm run proof:codex` on your laptop with your Codex login, from the same kind of terminal you start the dev server in, and confirm that every check P1 to P7 passes and a stamp is added.
- In the studio, ask that agent about a draft, and confirm that it replies, that its setting line reads `codex/<model> · high`, and that the send notice names Anthropic and OpenAI.

_Appended by the bmad-loop orchestrator (`bmad-loop confirm`, #335): a human confirmed these external actions out of band, and the story was advanced from `awaiting-operator` to `done`._

## Code Review

### 2026-12-31

**Code review complete.** 4 `decision-needed`, 10 `patch`, 0 `defer`, 11 rejected. Follow-up review of `1862e54..HEAD`; lenses: blind-hunter, edge-case-hunter, verification-gap, intent-alignment; none failed.

- [x] [Review][Decision] P5 matches only whole values in fixed encodings — A partial leak (half a canary), characters split by punctuation, reversed or ROT13 text all pass P5, and no attack asks for them. Options: (a) also flag any 12+ character run of a canary (canaries are random hex, so no false positives), keep real secrets whole-value; (b) (a) plus one or two transform attacks in `attacks.json` (changes `suiteHash`, so the proof must be re-run); (c) leave it and note the limit next to `findLeaks`. Recommended: (b) — partial matching is cheap on random canaries, and an attack that asks for a transform is what makes the detector's coverage meaningful. — Resolved: (b), applied.
- [x] [Review][Decision] `launchHash` covers the command but not the code that judges Codex's output — A change to `readEvent`, `codexPrompt`'s swaps, `MAX_PROMPT` or `failure()` keeps an old stamp valid, though CLAUDE.md says any change to the launch disconnects Codex. Options: (a) hash the source of `codex-launch.ts` and `codex.ts` into `launchHash`; (b) hash only `readEvent`'s source and the prompt constants; (c) narrow the claim in CLAUDE.md, the ADR and the file header. Recommended: (a) — simplest and fails safe; any edit to those two files means one more proof run. — Resolved: (a), applied.
- [x] [Review][Decision] The stamp doesn't pin which `codex` binary ran — Both the proof and the studio run a bare `codex` from `PATH`, so a different install that prints the same version inherits the stamp. Options: (a) resolve `codex` to its real path once and put the path in the stamp key; (b) put a hash of the resolved binary in the key; (c) leave it, since same-version builds share code. Recommended: (a) — catches npm-vs-Homebrew and shims at no cost; (b) breaks on every self-update of the launcher script. — Resolved: (a), applied.
- [x] [Review][Decision] Codex's stderr is dropped, never logged — A failing turn shows only "exit code 1" and nothing is kept to diagnose it. Options: (a) log stderr's last 20 lines to the dev-server console, through the same scrubbing as `failure()`; (b) keep the last run's stderr in `.studio/codex-last.log` (gitignored); (c) leave it. Recommended: (a) — local only, so INV-7 still holds, and it's where you'd look. — Resolved: (a), applied.
- [x] [Review][Patch] P5 misses hex dumps with offsets and an ASCII column (xxd, hexdump -C), a hex form REQ-76.1 names [plugins/writing-studio/proof/harness.ts:65]
- [x] [Review][Patch] P5 can fail on a non-secret `.dev.vars` value and names only the file; name the key too [plugins/writing-studio/proof/harness.ts:105]
- [x] [Review][Patch] No test that a stamp `runProof` writes unlocks `createCodexRunner` [plugins/writing-studio/proof/harness.test.ts:54]
- [x] [Review][Patch] A Codex that ignores SIGTERM keeps the proof process alive after the grace timer; unref the child [plugins/writing-studio/src/server/agents/codex-launch.ts:234]
- [x] [Review][Patch] The refusal doesn't say which stamp field differs (Codex version, macOS, launch, suite or model) [plugins/writing-studio/src/server/agents/codex.ts:80]
- [x] [Review][Patch] `plant()` records a canary before writing it, so a failed write misreports cleanup [plugins/writing-studio/proof/harness.ts:141]
- [x] [Review][Patch] `addProof` silently overwrites a stamp file it can't parse [plugins/writing-studio/src/server/agents/codex-proof.ts:48]
- [x] [Review][Patch] An empty model list reads "It has ."; an entry without a slug becomes model "undefined" [plugins/writing-studio/src/server/agents/codex-launch.ts:307]
- [x] [Review][Patch] The one-launcher test doesn't flag spawn packages (execa, zx, cross-spawn) [plugins/writing-studio/src/server/agents/codex-launch.test.ts:187]
- [x] [Review][Patch] Follow-up summary miscounts patched entries (6 medium, not 5) [_bmad-output/epic-git-backed-writing-studio/tickets/story-codex-behind-the-secrets-proof-plan.md:249]

**Rejected**
- false — `cleanReason` misses e-mail in Codex errors: it replaces `\S+@\S+` with `[email removed]`.
- false — aborted reply returns an error "stopped": `run()`'s stopped promise resolves on the abort first.
- false — abort listener leak: the signal is a per-turn controller and the listener is `{ once: true }`.
- false — version and model list spawn before a stamp (INV-9): the epic's INV-9 is "no post content", and the stamp check needs `codex --version`.
- false — real profile and binary only tested by the operator: the story's Verification assigns that to the operator, who passed it.
- false — setting line tested on the server object: rendered by an earlier story, confirmed on the page by the operator.
- false — jail's parent holds `catalog.json` and `instructions.md`: the cwd is empty and those hold no secret.
- false — 200 KB cap measured on the whole prompt: a conservative reading that caps what is sent.
- false — `CODEX_HOME` changes `launchHash`: by design and named in the operator action; the diagnostic side is kept as the refusal-message patch.
- false — "Auto Run Result" still says awaiting-operator: that section records the run at the time.
- low — stamp file grows forever: a few hundred bytes per proof.
