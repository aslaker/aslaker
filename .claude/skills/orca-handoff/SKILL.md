---
name: orca-handoff
description: Hands the session's next step to a new Orca agent in this worktree. Use when the user says 'orca handoff', 'hand this off to a new thread' or 'start the next step in a new Orca chat'.
---

# Orca handoff

Start the next step of this session in a new Orca agent in the same worktree, with a prompt that lets it begin the work without this conversation.

## The next step

Take the next step the session itself named: a handoff, a "what's next", a recommended skill. When it named none and `_bmad/` exists above the working directory, ask the `bmad` skill what comes next. When neither gives a step, ask the user. A step that is a skill must be one in your available skills list, because a slash command for a skill that isn't installed starts the new agent on nothing; when the named one is missing, say so and offer the closest installed skill or a plain task.

## The prompt

The new agent sees only this prompt and the worktree, so it holds:

- The slash command first (`/bmad-agent-pm ...`), with everything below as its arguments; with no skill, the task in one sentence.
- What was settled here, as decisions, not a recap of the conversation.
- The files this session produced or changed, as paths from the worktree root. They are in the same worktree, so they need no commit; the new agent reads them rather than a pasted copy.
- What is still open or was deliberately left for the next step.

## Before launching

Show the user the target (skill or task, surface) and the full prompt, and launch on their go-ahead; an edit they ask for is made and shown again. When the user said `now`, launch without showing.

## Launch

Write the prompt to a temp file and run:

```bash
orca agent launch --agent <id> --prompt "$(cat <file>)" --json
```

- `--agent` is the agent you are (`claude` for Claude Code, `codex` for Codex); `orca agent installed` lists the IDs.
- `--worktree` is left off: it defaults to the worktree holding the working directory, which is the one to hand off in.
- Add `--surface chat` or `--surface terminal` only when the user said `chat` or `terminal`; otherwise Orca follows their Chat | CLI setting.
- A lost launch reply is re-issued with `--retry-launch <operationId>` from the error, from the same directory, never as a fresh launch, which would open a second agent.

Report the new session's ID and whether Orca opened a chat or a terminal (`outcome.kind`), with `receipt.detail` when it fell back.
