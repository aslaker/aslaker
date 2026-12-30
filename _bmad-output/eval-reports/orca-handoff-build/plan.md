# Smithy execution plan: orca-handoff (approved 2026-12-29)

- Name: `orca-handoff` (personal tool, no prefix).
- For: start the session's next step in a new Orca agent in the current worktree. Consumer: that new agent, reading the prompt cold; it must be able to start the work from the prompt alone (slash command or task, what was settled, files produced as paths, what is open).
- Description: Hands the session's next step to a new Orca agent in this worktree. Use when the user says 'orca handoff', 'hand this off to a new thread' or 'start the next step in a new Orca chat'.
- Shape: plain skill (judgment plus one CLI call; no script).
- Registration: plain skill outside the registry (user-wide, not BMad-specific).
- Approach: lean.
- Lives at: `~/.claude/skills/orca-handoff/`.
- Files: `SKILL.md` only.

## Rests on

- Next step comes from any session, not only BMad; BMad routing is a fallback when `_bmad/` exists and the session named nothing.
- Launch via `orca agent launch`, which follows the user's Chat | CLI setting; `chat`/`terminal` overrides per launch.
- Show the target and prompt and wait for "go" by default; `now` skips it.
- Scope: everywhere (user-wide).

## Changes
