---
title: "Writing Studio, git-backed: epic UX"
template: ux-epic
version: 1.1.0
status: draft
created: "2026-12-27"
updated: "2026-12-29"
sources:
  - EXPERIENCE.md
  - DESIGN.md
  - mockups/Main.dc.html
  - mockups/BadgeStates.dc.html
  - _bmad-output/brainstorm-edit-production-content-locally/brainstorm-edit-production-content-locally.md
  - _bmad-output/brainstorm-edit-production-content-locally/loose-ends.md
  - _bmad-output/epic-writing-studio/epic-writing-studio.md
  - _bmad-output/epic-writing-studio/epic-writing-studio-retrospective.md
  - plugins/writing-studio/src/admin/StudioPage.tsx
  - plugins/writing-studio/src/admin/agents.ts
  - src/lib/posts.ts
  - digital-garden/README.md
  - src/styles/global.css
  - _bmad-output/epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md
  - _bmad-output/epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio/prd-epic-git-backed-writing-studio.md
---

# Writing Studio, git-backed: epic UX

## Table of Contents

- [Context and inherited system](#context-and-inherited-system)
- [Screens and IA](#screens-and-ia)
- [Flows and journeys](#flows-and-journeys)
- [States and edge cases](#states-and-edge-cases)
- [Component and visual deltas](#component-and-visual-deltas)
- [Microcopy and accessibility](#microcopy-and-accessibility)
- [Mockups and visual references](#mockups-and-visual-references)
- [System impact and deferred](#system-impact-and-deferred)
- [Open questions](#open-questions)

## Context and inherited system

- UX-first: this design comes before the epic and its PRD. John writes the epic PRD from it, so it uses no REQ IDs yet.
- Scope: slice 2 of taking EmDash off adamslaker.dev, a standalone, dev-only, git-backed Writing Studio ([intent doc](../../brainstorm-edit-production-content-locally/brainstorm-edit-production-content-locally.md)). Slice 1 is merged: posts are `posts/<slug>/post.md` with a `stage` field.
- Inherited system: none. There is no site-wide `DESIGN.md`. A local `DESIGN.md` will take its tokens from `src/styles/global.css` (lime and emerald accents, zinc neutrals, Space Grotesk, Inter, JetBrains Mono).
- Carried over from the old studio ([epic](../../epic-writing-studio/epic-writing-studio.md), `plugins/writing-studio/`): the agent roster, the focus layout, streaming with Stop, proposal cards, the send-to-Anthropic notice, the badge that always shows where saves go, the drafts list and PR opening with `gh` (see [loose-ends.md](../../brainstorm-edit-production-content-locally/loose-ends.md) section 2).
- Settled before this session: every save is a commit. Studio commits touch only `posts/<slug>/`. Pending human edits are committed as human before an agent runs. A draft PR opens on the first save, which pushes once (since 2026-12-29, every save on a branch with no open PR pushes). Pushes happen on a step change or an explicit Sync (Finish → Publish is the exception since 2026-12-28). The studio is dev-only and uses the local Claude Code login.
- Settled in this session (2026-12-27):
  - Stages become `seed`, `growing`, `ready`, `draft`, `published`. This adds `draft` to `POST_STAGES` in `src/lib/posts.ts`. The exact step is recorded only in the `Studio-Step` commit trailer.
  - The studio saves only the post that matches the current `blog/<slug>` branch. Every other post opens read-only, and the badge says why and points to `/start-writing <slug>`.
  - Revise stays agent-free unless Adam asks, on the text he selects.
  - Outside material lands in `posts/<slug>/` from slice 2: `blog-router` writes a seed as `seed.md` with `stage: seed`, and a full draft as `post.md` with `stage: draft`. Each post enters at the step its stage points to.
  - Any outside agent has to be told how to write into `posts/`, which needs a written guide for outside agents (see System impact).
  - Outside commits carry `Studio-Author: agent` and `Studio-Agent: <that agent's name>` (for example `duet`), never a hard-coded name. A commit with no trailers shows as "Outside studio" with its git author.
  - The slug locks when `/start-writing` runs. It offers a slug based on the shaped title and renames the folder on main first. The studio never renames.
  - Go straight to styled screens in Claude Design, with no lo-fi round.
- Settled with the approved prototype (2026-12-28):
  - Posts gain an optional `excerpt`, set in Finish, for the blog list ([Excerpt](EXPERIENCE.md#excerpt)).
  - Each agent has its own provider, model and effort, set in files with no settings screen ([Agent settings](EXPERIENCE.md#agent-settings)). Claude and Codex come first.
  - The studio shows each agent's setting and names every company the post goes to ([Send notice](EXPERIENCE.md#send-notice)).
  - Finish → Publish commits, and the push waits for the Publish button.
  - A post with no tags fails the preflight and can't be published. A tag that isn't on the list only warns.
  - The preflight has no "point is clear" row.
  - Finish keeps an editable title with options from Clio. The prototype doesn't show it.
- Spines: [EXPERIENCE.md](EXPERIENCE.md) (screens, flows, components, states, copy) and the local [DESIGN.md](DESIGN.md) (tokens). Both win over any mockup.

## Screens and IA

The full inventory is in [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture). The surfaces are:
- the post list
- the post workspace (stepper, main pane, agent rail)
- the save badge and its popover
- the History drawer
- the selection toolbar and suggestion cards
- image upload
- the Publish confirmation

Non-UI work for the PRD:
- the `blog-router` change and the guide for outside agents
- the `draft` stage in `src/lib/posts.ts`
- the slug lock in `start-writing`
- the R2 upload endpoint
- the `excerpt` field on the site
- agent settings files and the Codex provider
- commit trailers

## Flows and journeys

### Step flow (settled 2026-12-27)

| Step | Adam | Agents | A save writes | Stage after |
|---|---|---|---|---|
| 1. Seed | Reviews and extends the seed. Most seeds arrive from an outside agent conversation (for example Claude Duet) | None in the studio | `seed.md`, `notes.md` | seed → growing |
| 2. Shape | Accepts or edits the title, point and audience | Clio proposes titles. The Skeptic proposes the point and audience | `post.md` front matter | ready |
| 3. Draft | Steers with messages and picks a direction | The Drafter writes all of `post.md`. Clio, the Editor and the Skeptic comment in parallel. Only the Drafter writes | One agent commit for each Drafter round. A version is a commit, and there is no pin | draft |
| 4. Revise | Makes his own pass in the rich editor, the main learning signal | Only when Adam asks, on the text he selects: the Editor checks it against `LEARNED.md`, the Skeptic tests the point, the Drafter rewrites the selection. Each reply comes back as a suggestion card | Human commits. Accepting a card with edits makes two commits | draft |
| 5. Finish | Sets the title, description, excerpt, tags, hero image and alt text, previews the post and runs the preflight | Clio proposes description, excerpt and title options | Front matter and an R2 upload | draft |
| 6. Publish | Sets the post to published and marks the PR ready. Merging the PR is the deploy | None | `stage`, `publishedAt` | published |

- A step change is always Adam's click, and every step change pushes except Finish → Publish. That one commits the Finish fields, and the Publish button pushes.
- Adam can go back a step, for example Revise → Draft for a full redraft.
- Moving forward has gates: Shape needs a title, a point and an audience, and Publish needs a passing preflight.
- Revise stays agent-free unless Adam asks (Adam, 2026-12-27).

Journeys across screens (a Duet seed through to publish, a Duet draft, a read-only post, a PR that merged early): [EXPERIENCE.md#key-flows](EXPERIENCE.md#key-flows).

## States and edge cases

See [EXPERIENCE.md#state-patterns](EXPERIENCE.md#state-patterns) and [EXPERIENCE.md#save-badge-states](EXPERIENCE.md#save-badge-states) (13 badge states).

## Component and visual deltas

Behavior is in [EXPERIENCE.md#component-patterns](EXPERIENCE.md#component-patterns), including history, tags and image upload. The visuals are a local [DESIGN.md](DESIGN.md) built from the site tokens: dark only, lime reserved for Adam and the primary action, and one color per author.

## Microcopy and accessibility

Copy rules and examples: [EXPERIENCE.md#voice-and-tone](EXPERIENCE.md#voice-and-tone). Keyboard and screen reader rules: [EXPERIENCE.md#accessibility](EXPERIENCE.md#accessibility). This is a working baseline, not a WCAG audit.

## Mockups and visual references

- Approved by Adam on 2026-12-28: the [interactive prototype](https://claude.ai/artifact/BUt45PHPrAFyfBRL62mPMw) (private to his account), with its source files in [mockups/](mockups/). The screen list is in [EXPERIENCE.md#information-architecture](EXPERIENCE.md#information-architecture).
- Seed, Shape and the title field in Finish have no mockup.
- Outbound brief, now historical: [claude-design-brief.md](claude-design-brief.md). It predates the excerpt and the agent settings.

## System impact and deferred

- New: a guide for outside agents, for example `posts/README.md`, saying how any agent plants a seed or hands over a draft: the folder, `seed.md` or `post.md`, the stage, and the `Studio-Author` and `Studio-Agent` trailers. `blog-router` follows it.
- Changed: `POST_STAGES` gains `draft`.
- Changed: `start-writing` locks the slug.
- Changed: the site gets the excerpt. `postSchema` in `src/lib/posts.ts` gains an optional `excerpt`. `toWriting()` in `src/lib/blog.ts` uses it for the blog list and falls back to `description`. The post page (`src/pages/blog/[slug].astro`) builds its meta description from `writing.excerpt` today, so it must switch to `description`.
- New: agent settings. Defaults are in `plugins/writing-studio/agents.config.json` and personal overrides in `.studio/agents.json`, both read on every turn.
- **Risk for the PRD and the architecture: Codex could read local secrets.** Prove that Codex can't read `.dev.vars` and other secrets before connecting it.
  - Today's protection is specific to the Agent SDK: `READ_DENY_RULES` and `readGate` in `plugins/writing-studio/src/server/agent.ts`. Neither covers Codex.
  - The proof should cover `.dev.vars*`, `.env*` and `.wrangler/` in the worktree, and secrets outside it, such as `~/.config/adamslaker.dev/dev.vars`. It should cover shell commands as well as file reads.
  - An agent set to Codex shows an error on its turn until `npm run proof:codex` has passed for the installed Codex version and that model. Codex is macOS-only.
- Deferred: light theme, scheduling (`publishAt`), the "How this post was written" page, and the studio as its own app.

## Open questions

- Resolved: tags ship in slice 2, `finish-writing` adds new tags, and the list is `src/data/tags.json` (PRD OQ-1, REQ-93).
- Resolved: no rebase after an early merge. The next save pushes and opens a new draft PR from the same branch, and blog PRs merge with merge commits ([design document](../arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md), AD-9).
- Resolved: unsaved edits buffer every 5 seconds, and 2 minutes with no typing commits them as human without a push (PRD REQ-16, REQ-18; [design document](../arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md), AD-10).
- Resolved: the RSS feed and `llms.txt` show the excerpt, falling back to the description (PRD REQ-94).
- Resolved: one working folder, `.studio/` ([design document](../arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md), AD-11).
- Resolved: the route is `/studio`, dev only, outside `/_emdash/` ([design document](../arch-epic-git-backed-writing-studio/arch-epic-git-backed-writing-studio.md), AD-3).
