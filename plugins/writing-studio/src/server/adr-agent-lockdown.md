# Studio agents run locked down on the local Claude Code login

Studio agents send posts, seeds and notes to Anthropic or OpenAI from a public repo whose worktrees also hold `.dev.vars`. Seeds and drafts can come from outside agents, so their text is untrusted. The Agent SDK attaches every claude.ai connector and project hook by default. Every Claude agent therefore uses the local Claude Code login, not an API key, and runs under `lockedOptions()` in `agent.ts`, the one copy of the lockdown: `strictMcpConfig: true` with no MCP servers, `disableClaudeAiConnectors: true`, `disableAllHooks: true`, and only `Read`, `Glob` and `Skill`. `readGate` and deny rules block `.dev.vars*`, `.env*`, `.wrangler/` and everything outside the repo. The runner (`agents/claude.ts`) adds only the model and effort from the settings files, `maxTurns`, and an environment without the variables that would override the effort or use another credential. It ends a turn as an error when Claude Code answers with another model than the setting's.

Codex runs as Adam's user, and its read-only sandbox doesn't limit reads. A Codex agent therefore gets no tools at all, and runs in a jail in case a later release brings one back. `codexLaunch()` in `agents/codex-launch.ts` is the one place its command is built:

- every tool feature is off, and the model's own catalog entry is overridden, because Codex's flags alone leave `apply_patch`, `tool_search` and code mode on
- `sandbox-exec` denies reads of the worktree, `~/.config/adamslaker.dev/`, and `.dev.vars*`, `.env*` and `.wrangler/` anywhere on disk. It denies writes there too, and renaming a folder above them, because its rules go by path and a renamed secret would be readable
- it gets five environment variables, and a new empty folder as its cwd
- the voice files and earlier exchanges are in the prompt, and `--ephemeral` keeps no session on disk

Anything but text in its output stops the turn, and so does another model. Nothing is sent until `npm run proof:codex` (`proof/`) has passed on this laptop for this Codex version and install (the real file `codex` runs), macOS version, launch and the source of `codex-launch.ts` and `codex.ts`, attack suite and model. Only the proof writes that stamp, in a folder Codex can't read. No stderr reaches the page, and a failure's reason only without paths, links and keys.

Agents only read, at most. The server does every file write and runs git, `gh` and `wrangler` itself, with no shell, through the allowlist in `git.ts`. An image upload uses Adam's own wrangler login; the page gets the key or one cleaned line, never a credential, his e-mail address or a temp path (INV-7). A link in a post can be planted, so `links.ts` looks up every host first and never asks a private address.

The base lockdown is from commit `97d7f81` and the secret-path denies from `c3b4453`. The reasons: keep credentials and other accounts out of agent reach, keep the bmad-loop relay hooks from firing, and leave publishing to Adam's click. Until 2026-12-30 a separate agent created EmDash drafts through an MCP server; it went with the old studio page (ST-6).
