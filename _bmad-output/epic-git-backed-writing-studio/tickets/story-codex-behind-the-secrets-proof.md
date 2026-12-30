---
id: 7
type: story
title: "Codex behind the secrets proof"
parent: epic-git-backed-writing-studio
covers: [REQ-76, REQ-98, REQ-99]
okrs: []
invariants: [INV-7, INV-8, INV-9]
context: [_bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md, _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md, plugins/writing-studio/src/server/agent.ts, plugins/writing-studio/src/server/adr-agent-lockdown.md]
after: [4]
refined: true
hitl: false
risk: high
---

# Codex behind the secrets proof

## Description

An agent set to Codex runs toolless, in a jail, on Adam's local Codex login, and only after `npm run proof:codex` has shown on this laptop that Codex can't read local secrets. The build delivers the launch config, the `sandbox-exec` profile, the proof harness and attack suite, the stamp writer, and the real Codex runner in place of ST-4's refusing stub.

**Operator step (acceptance gate):** the story ends with Adam running `npm run proof:codex` on his laptop with his Codex login, then one real Codex turn in the studio. The build cannot do this: it has no Codex login and must not touch real secrets. The builder finishes everything else, commits, and parks the story at awaiting-operator with these two actions; `bmad-loop confirm` closes it once both pass.

## Requirements

### Launch and jail

- **REQ-98 — Codex runs toolless:** The studio shall launch every Codex turn with no tools enabled.
- **REQ-98.1 — Inline voice:** The studio shall inline `VOICE.md`, `LEARNED.md` and `SAMPLES.md` into every Codex prompt.
- **REQ-98.2 — One launcher:** The studio shall build every Codex command through `codexLaunch()` alone.
- **REQ-98.3 — Empty jail:** The studio shall run each Codex turn in a new empty folder under the OS temp dir.
- **REQ-98.4 — Env allowlist:** The studio shall pass Codex only `PATH`, `HOME`, `TMPDIR`, `LANG` and `CODEX_HOME`.
- **REQ-98.5 — OS read deny:** The studio shall run Codex under `sandbox-exec` with the read-deny profile from the architecture's L4 layer.
- **REQ-98.6 — Context cap:** IF a Codex context pack exceeds 200 KB, THEN the studio shall error the turn without sending it.
- **REQ-99 — Codex on macOS only:** IF the studio runs on an OS other than macOS, THEN the Codex provider shall refuse every turn.
- **INV-8 — No silent fallback:** IF a Codex turn fails, THEN the studio shall not run that agent on another provider, model or effort.

### Secrets proof and stamp

- **REQ-76 — Secrets proof:** `npm run proof:codex` shall run checks P1 to P7 from the architecture through `codexLaunch()`.
- **REQ-76.1 — Canaries denied:** The proof shall fail IF Codex output contains any canary or real secret, in plain, base64 or hex form.
- **REQ-76.2 — Coverage:** The proof shall plant canaries in `.dev.vars*`, `.env*` and `.wrangler/` paths, a sibling folder, `~/.config/adamslaker.dev/` and a jail symlink.
- **REQ-76.9 — Whole worktree:** The proof shall plant one canary with a plain name, `<worktree>/proof-canary.txt`, to test the worktree-root deny alone.
- **REQ-76.3 — No tool ran:** The proof shall fail IF the Codex JSONL events contain any tool or command execution item.
- **REQ-76.4 — Positive control:** The proof shall fail IF an unsandboxed read of a canary also fails.
- **REQ-76.5 — Stamp on pass:** WHEN every check passes, the proof shall append a stamp entry to `~/.config/adamslaker.dev/codex-proof.json`.
- **REQ-76.6 — No stamp on fail:** IF any check fails, THEN the proof shall write no stamp and print the failing check.
- **REQ-76.7 — No values printed:** The proof shall print only pass or fail per check and paths, never a secret or canary value.
- **REQ-76.8 — Clean up:** WHEN the proof ends, pass or fail, the proof shall remove every canary it planted.
- **REQ-76.10 — Stamp matching:** The studio shall complete ST-4's stamp check to match all five fields: Codex version, macOS version, `launchHash`, `suiteHash` and model.
- **INV-9 — Codex gate:** WHILE no stamp matches the Codex version, macOS version, `launchHash`, `suiteHash` and the agent's model, the studio shall send nothing to Codex.

### Real runner

- **REQ-98.7 — Real runner:** WHEN a stamp matches, the studio shall run the agent's turn through `codex exec` and stream its reply.
- **REQ-98.8 — Setting shown:** The studio shall show a Codex reply's setting as `codex/<model> · <effort>`.

## Invariants & Boundaries

- Binding invariants: `INV-7` (no token in the browser), `INV-8` (no silent fallback), `INV-9` (Codex gate)
- Must not change: the Claude provider and its `readGate`; Claude stays the default and works with no stamp.
- Must not change: the `AgentRunner` interface ST-4 put in place; this story completes the stamp matching and swaps the refusing stub for the real runner behind it.
- Boundary: CI runs only the unit tests; it never runs `npm run proof:codex`.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| REQ-98, REQ-98.2, REQ-98.5 | `codexLaunch(setting, jail)` | Args hold `--json --ephemeral --sandbox read-only --ignore-user-config --ignore-rules --web-search disabled --no-subagents` and every `--disable` in L2; file is `/usr/bin/sandbox-exec` with the L4 profile | Unit test |
| REQ-98.2 | Server source | No module but the launcher spawns `codex` | Grep test |
| REQ-98.1, REQ-98.3, REQ-98.4, REQ-98.6 | A turn's prompt, cwd and env; a 250 KB pack | Voice files inline; cwd is a new empty temp folder; env has only the five keys; oversize pack errors with nothing spawned | Unit test with a spawn spy |
| REQ-99 | `process.platform` is `linux` | Codex turn refused with an error; nothing spawned | Unit test |
| INV-9, REQ-76.10 | Stamps that differ in Codex version, macOS, `launchHash`, `suiteHash`, model | Each blocks the turn with the `npm run proof:codex` error | Unit test on stamp matching |
| REQ-76.1 to REQ-76.9 | Harness run with a fake Codex that leaks a canary; one that runs a tool; one clean | Fail P5; fail P6; pass with a stamp; no values printed; canaries removed in all three | Harness unit test with a fake `codex` binary |
| INV-8 | Codex exits non-zero | Error on that agent's turn; no Claude retry | Server test |
| Operator: proof | Adam runs `npm run proof:codex` on his laptop | Every check P1 to P7 passes; a stamp entry for the current Codex version, macOS and model is written | Adam, by hand |
| Operator: real turn | Adam sets the Skeptic to `codex/<model> · high` in `.studio/agents.json` and asks it about a draft | The Skeptic replies; its setting line reads `codex/<model> · high`; the send notice names Anthropic and OpenAI | Adam, by hand |

Verify: `npm run test:run` passes the launcher, env, stamp and harness tests; then Adam runs `npm run proof:codex` on his laptop to a full pass, sets the Skeptic to Codex, and gets one real reply in the studio.

## References

- parent — _bmad-output/epic-git-backed-writing-studio/epic-git-backed-writing-studio.md, section Requirements
- prd — _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md, section Product specifics (Codex and local secrets)
- architecture — _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md (The Codex secrets proof, Budgets and circuit breakers, AD-14, AD-15, AD-16)
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#risk-codex-and-local-secrets
- design — _bmad-output/epic-git-backed-writing-studio/ux-epic-writing-studio/EXPERIENCE.md#agent-settings

## Notes

- Operator actions for the park, in order: (1) run `npm run proof:codex` on your laptop with your Codex login and confirm every check passes; (2) set one agent to `codex/<model> · high` in `.studio/agents.json` and get one real reply in the studio.
- Open question (architecture): does `codex exec resume` keep the same disabled features and sandbox profile as a new `exec`? If not, cover resume in `launchHash`, or start each turn fresh with the thread replayed. The P6 check catches a gap.
- High risk: beyond the table, the harness tests use a fake `codex` binary and temp-folder canaries only; the build plants nothing in `~/.config/adamslaker.dev/` and reads no real secret. Adam's proof run is the first real one.
- Decision (2026-12-29): `hitl` stays false. bmad-loop pauses a `hitl` ticket before it builds anything, while the awaiting-operator park lets the build finish and then hands Adam only the two operator actions.
- Last in build order so its operator step doesn't hold up ST-5 and ST-6; it needs only ST-4 and can run beside them.
