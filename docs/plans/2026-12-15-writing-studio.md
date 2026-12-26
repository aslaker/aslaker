# Writing Studio

A dev-only area in the EmDash admin for drafting blog posts with AI agents
that write in Adam's voice. It lists digital garden ideas and drafts, and
lets Adam pick one and iterate on it with a panel of agents. It exists only
when EmDash runs locally (`npm run dev`); nothing of it ships to production.

Status: built (stories 1 to 3, closed 2026-12-17). Shaping, the panel and
the hand-off run on real data and Agent SDK sessions in
`plugins/writing-studio/`. The studio targets the production EmDash by
default (`EMDASH_URL` and `EMDASH_TOKEN` in `.dev.vars`; unset, it shows
"EmDash: not set up" and refuses to hand off). `npm run dev:local` points
it at the dev server's own EmDash with `EMDASH_LOCAL_TOKEN`, for testing
large or structural changes. One target decides the hand-off, the Drafts
tab and the editor links, and the page always shows it.

## Goals

- Shape a `digital-garden/` idea until it has a point and an audience, then
  draft it into a post that lands in EmDash as a draft.
- Iterate with several specialized agents at once, all using the voice
  rules already in `.claude/skills/writing-style/`.
- Keep the existing writing loop intact: `blog-drafts/` holds the untouched
  first draft, EmDash holds the post, `learn-blog-finals` compares them.

Not goals: publishing from the studio, running in production, a general chat
UI, replacing the EmDash editor, editing a post once it's in EmDash (Adam
finishes it by hand in the editor).

## Decisions

| Question | Decision |
| --- | --- |
| Voice source of truth | `writing-style` (`VOICE.md`, `LEARNED.md`, `SAMPLES.md`). Clio sits on the panel and reads it; Clio's own creative record is not used for voice |
| Panel shape | Agents respond in parallel; "send to one" addresses a single agent |
| Session storage | Gitignored files under `.studio/sessions/<slug>/` |
| Starting points | Garden items. EmDash drafts are listed only to open them in the editor |
| Who writes | Only the Drafter rewrites the post; Clio, Editor and Skeptic comment. One draft, not four competing ones |
| Hand-off | One action, "Create EmDash draft": saves the pinned version to `blog-drafts/` (once), creates the EmDash draft, links the garden idea, then on a `blog/` branch commits just those two files, pushes and opens the first-draft PR into main (a PR failure is recorded and offers Retry; it never undoes the hand-off). After that EmDash is the source of truth and the session is a read-only record |
| Idea status | One status per idea, shown the same in the list and on the idea card: seed / growing → ready → drafting → in EmDash → published. The garden file stores seed, growing, ready and published; "drafting" (a drafting session exists) and "in EmDash" (handed off) come from the studio session, so shaping only ever moves an idea to ready |
| Editor panel | Not in v1. Field-level suggestions without the body aren't worth it; revisit only for surgical body edits (select a passage, ask for a change) |
| Writing to EmDash | Through the site MCP server, not a hand-rolled Markdown to Portable Text converter |

## Why there's a Node layer

`@astrojs/cloudflare` 14 runs dev through `@cloudflare/vite-plugin`, so the
site and EmDash plugins run in workerd, even locally. With `nodejs_compat`,
workerd has `node:fs`, but over a virtual file system (the bundle and a
scratch `/tmp`), not the repo, and it has no `child_process`. The studio
needs to read and write repo files and to run the Claude Agent SDK, which
spawns the Claude Code CLI. Those parts run in the Vite dev server, which is
Node.

A workerd-only version (garden files bundled with `import.meta.glob`, the
Anthropic API called with `fetch`) would need an API key, couldn't write
to the repo, and would have to copy the voice prompts instead of loading the
skills. It was rejected for that reason.

## Architecture

```
Browser  /_emdash/admin/plugins/writing-studio/...
  └─ Studio page (native plugin, React): garden list, drafts list, session view
        │ fetch + server-sent events, same origin
Node     Vite dev server middleware at /__studio/*  (dev only)
  ├─ reads/writes digital-garden/, blog-drafts/, .studio/sessions/
  └─ runs agents with the Claude Agent SDK, cwd = repo root,
     settingSources: ['project'] so .claude/skills load
        │
EmDash   /_emdash/api/mcp  (site MCP server, personal access token)
  └─ the hand-off creates the draft post
```

### Pieces

1. **Native plugin** `plugins/writing-studio/`, a local package added as a
   `file:` dependency. Registered in `astro.config.mjs` only for
   `astro dev`. Exports:
   - `pages`: `/studio` (garden + drafts lists, session view).
   - Built with Kumo components and Lingui strings, per the
     `creating-plugins` skill's admin rules.
   - Needs no EmDash routes, storage or capabilities of its own.
2. **Dev middleware**, a small Astro integration whose Vite plugin adds
   `/__studio/*` in `configureServer`. It only exists under `astro dev`.
   It rejects requests whose `Origin` isn't the dev server.
   Endpoints (sketch):
   - `GET /__studio/garden`: garden items with front matter.
   - `GET /__studio/drafts`: files in `blog-drafts/`.
   - `GET /__studio/target`: the target EmDash's kind and origin, or why
     none is set up (never a token).
   - `GET /__studio/emdash-drafts`: the target's draft posts, read over
     EmDash's REST API with the target's token, each with its editor link.
   - `POST /__studio/sessions`: start a session from a garden slug.
   - `POST /__studio/sessions/:id/shape`: write the agreed title, point and
     audience to the garden file and set `stage: ready`.
   - `POST /__studio/sessions/:id/turn`: send a message to all agents or
     one; streams each agent's output as server-sent events.
   - `POST /__studio/sessions/:id/pin`: mark a version as the current draft.
   - `POST /__studio/sessions/:id/hand-off`: write the pinned version to
     `blog-drafts/` if that file doesn't exist yet, create the EmDash draft
     through the site MCP server, record the post in the garden file and
     the session, and lock the session. Then commit `blog-drafts/<slug>.md`
     and the garden file by explicit pathspec, push and open (or link) the
     first-draft PR with `gh`, recording it as `handoff.pr`.
   - `POST /__studio/sessions/:id/pr`: run that PR step again after it
     failed (409 without a hand-off or while busy).
   - `GET /__studio/sessions/:id/progress`: the running hand-off's or PR
     retry's steps (lookup, create, save, commit, push, pr, each pending,
     running, done, skipped or failed), `{ steps: [] }` when none runs. The
     studio polls it to show one line per step while it waits.
3. **Agents.** One Agent SDK session per panel member, resumed across turns
   so each keeps its own context. All read `writing-style` first. Starting
   roles:
   - **Drafter**: writes the full post in Adam's voice. The only agent
     that produces the draft; always on.
   - **Clio**: hooks, titles, cutting slop, guarding the voice.
   - **Editor**: checks the draft against `LEARNED.md`.
   - **Skeptic**: is the point earned, and is it right for the audience.
   Agents get read-only tools on the repo plus the EmDash MCP tools they
   need. Only the middleware writes files.

### Session files

```
.studio/sessions/<slug>/
  session.json     # source (garden slug or EmDash id), agents, SDK session ids
  turns.jsonl      # every message to and from each agent
  current.md       # the pinned draft
```

## Flows

The page shows three steps: Shape, Draft, Finish in editor.

1. **Pick an idea** from the Garden tab. The page shows its seed, point and
   audience.
2. **Shape (only when the title, point or audience is missing).** Clio
   (title) and the Skeptic (point, audience) open with questions and a
   first proposal. Adam replies to both or to one, and each round the
   agents return the proposal as structured fields, not just prose. A
   "Proposed for the garden file" card shows the current title, point and
   audience, marks fields an agent just changed ("updated") and fields Adam
   typed himself ("edited by you"). Whatever is in the card is what gets
   saved. "Write to garden file" sets `stage: ready` when all three are
   filled; with any missing it reads "Save progress" and keeps the idea a
   seed or growing. An optional checkbox appends the conversation as a short
   "Shaping notes" list, and a preview shows exactly what will be written.
3. **Draft.** "Start drafting" runs the panel. The Drafter writes; the
   others comment. Adam sends messages to the whole panel or one agent.
   Each round the Drafter runs produces a numbered version (v1, v2, …)
   with a one-line summary of what changed; earlier rounds stay above,
   dimmed. Each idea keeps its own session, so switching ideas loses
   nothing.
4. **Pin** the Drafter version that's good enough to hand off. Re-pinning
   is fine.
5. **Create EmDash draft.** Saves `blog-drafts/<slug>.md` once, in the
   format its README describes (`title`, `created`,
   `source: writing-studio`), creates the post as a draft, and links the
   garden idea. The idea shows "in EmDash" and the session becomes a
   read-only record.
6. **Finish in the editor.** "Open in editor" goes to the post. Adam edits
   and publishes there, then sets the garden item's `stage` and `post` as
   the garden README describes. (Later: the studio could offer that update
   when it sees the post published.)

**Layout during a session.** The page switches to a focus mode that fits in
one screen and never grows. A one-line bar shows the idea's title,
status, details (on demand) and the three steps; the ideas list opens from
an "Ideas" button. Below it, two panes that each scroll on their own: the
document on the left (the proposal while shaping; the draft with version
tabs, change highlighting and Pin while drafting) and the conversation on
the right with the message box fixed at the bottom. The Drafter's turns
appear in the thread as one line ("wrote v3 · Added an example", View,
Pin), not as the full text. Older rounds collapse their comments to one
line; long comments clamp to three lines.

The Drafts tab lists `blog-drafts/` files (read-only, for the learning
loop) and the target EmDash's drafts (link to its editor: absolute for
production, relative for local). It starts no sessions.

## Guardrails

- Dev only: the plugin and the middleware are registered only under
  `astro dev`. A test checks the production build has no `/__studio` and no
  studio plugin.
- `blog-drafts/` files are written once and never edited.
- The studio can create and edit drafts but never publish or delete. The
  middleware enforces this with a `canUseTool` allowlist of MCP tools,
  because the token's scopes don't hide publish tools (see spike results).
  The token lives in `.dev.vars` (gitignored).
- Agent sessions run with `strictMcpConfig: true` and
  `disableClaudeAiConnectors: true`, so they reach the EmDash server only,
  never the account's claude.ai connectors.
- `.studio/` is added to `.gitignore`. The repo is public.
- Draft content goes to Anthropic only from an explicit action (start,
  send), and the UI says so, per the editor panel guidance.

## Spike: prove the risky parts first

Pass all three before building the UI:

1. **Middleware order.** A `/__studio/ping` route added in a Vite
   `configureServer` hook answers from Node under `astro dev` and isn't
   swallowed by the Cloudflare plugin's request forwarding to workerd.
2. **Skills load.** An Agent SDK `query()` with `cwd` at the repo root and
   `settingSources: ['project']` can use `writing-style` and Clio
   (`bmad-creative-agent-director`).
3. **Local MCP writes.** With a Contributor personal access token, an
   agent creates a draft in the `posts` collection through
   `http://localhost:4321/_emdash/api/mcp`, and the body renders correctly
   in the editor.

### Spike results (2026-12-15)

All three passed, on Astro 7.4, `@astrojs/cloudflare` 14.4, `emdash` 1.7
and `@anthropic-ai/claude-agent-sdk` 0.3.348.

1. **Middleware order: pass.** An integration that adds a Vite plugin
   (`enforce: 'pre'`, `configureServer`) in `astro:config:setup`, only when
   `command === 'dev'`, served `/__studio/ping` from Node 24 with the repo
   root as `cwd`. Normal routes (`/blog`) still went to workerd.
2. **Skills load: pass.** `query()` with `cwd` at the repo root and
   `settingSources: ['project']` listed `writing-style`,
   `bmad-creative-agent-director` and `creating-plugins`, invoked
   `writing-style`, and read `VOICE.md`. It authenticated with the local
   Claude Code login (`apiKeySource: none`), so no API key is needed.
   One Opus turn with a skill load cost about $0.37 in reported usage.
3. **Local MCP writes: pass.** A token created at
   `POST /_emdash/api/admin/api-tokens` (session cookie from the dev bypass
   plus `X-EmDash-Request: 1`) with scopes `content:read`, `content:write`,
   `schema:read` let an agent call `schema_get_collection`,
   `content_create` and `content_get`. It created a `draft` whose body was
   valid Portable Text (`h2`, a paragraph with `strong` and a link,
   a bullet list), and `portableTextToProsemirror` loaded it as heading,
   paragraph and bulletList nodes. Not yet checked by eye in the editor.

What the spike changed in the design:

- **Agents must be locked down.** By default an SDK session also connects
  every claude.ai connector on the account (Gmail, Drive, Linear and so
  on). Always pass `strictMcpConfig: true` and
  `settings: { disableClaudeAiConnectors: true }`; with both, only the
  EmDash server connected and skills still loaded.
- **The token can publish.** Scopes don't hide tools: `tools/list`
  returned all 78 tools, including `content_publish`,
  `content_permanent_delete` and `schema_delete_collection`, and the token
  belongs to the admin user. A separate Contributor user would enforce
  this in EmDash; until then the middleware enforces it with a
  `canUseTool` allowlist (`content_list`, `content_get`, `content_create`,
  `content_update`, `content_compare`, `schema_get_collection`) that denies
  everything else. Revoking a token needs the `admin` scope or a session.
- **Model per role.** Use a cheaper model (Sonnet) for most panel roles
  and keep Opus for the Drafter, since a four-agent panel multiplies cost
  on every turn.
- Local dev needs `.dev.vars` (copied from `.dev.vars.example`) and one
  visit to the dev bypass, which applies the seed.

## Build order

1. Spike (above). Done.
2. Story 1: plugin skeleton, dev-only registration, middleware, garden and
   drafts lists, a single-agent session with streaming, session files.
3. Story 2: shaping, the full panel (parallel agents, send to one, pin)
   and the hand-off ("Create EmDash draft").

The mock-data prototype was the UI baseline for story 1. Stories 1 to 3
replaced `mock.ts` and `synthetic.ts` with real data, so nothing synthetic
is left.

## Prototype status and open items

Decision (2026-12-16): keep the prototype as the UI baseline. Layout,
styles, components and the status model carry forward; `mock.ts` and
`synthetic.ts` are throwaway and get replaced by real data and Agent SDK
sessions. A production build (`npm run build`) contains no studio code,
because the plugin is registered only under `astro dev`.

Open items for the stories:

- **First-draft file name.** The prototype names
  `blog-drafts/<garden-slug>.md`, but that folder's README names drafts by
  the slug they'll publish under. Derive it from the shaped title, and
  record the garden slug in the draft's front matter so the two link up.
- **Dev-only registration.** `astro.config.mjs` checks
  `process.argv.includes('dev')`. Prefer the integration's `command` from
  `astro:config:setup` if EmDash allows registering plugins there, and add
  a test that the production build has no studio code.
- **Model per role.** Opus for the Drafter, Sonnet for the rest is the
  starting guess (spike: about $0.37 for one Opus turn that loaded a skill).
  Confirm with real sessions.
- **Persisted state.** Sessions, numbered versions, the pinned version and
  "in EmDash" live in `.studio/sessions/`; the prototype keeps them in page
  state and loses them on reload.
- **Stop.** Real streaming needs to cancel the SDK query, not just stop
  showing text.

## References

- EmDash docs: React admin extensions, Choosing a plugin format,
  Distributing native plugins (local development), AI Tools, MCP Server
  Reference.
- `.claude/skills/creating-plugins/references/admin-ui.md`: native pages
  (and content editor panels, if surgical body edits come back).
- `digital-garden/README.md`, `blog-drafts/README.md`,
  `.claude/skills/writing-style/README.md`.
