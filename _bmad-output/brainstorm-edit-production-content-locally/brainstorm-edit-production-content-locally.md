---
title: Git-backed Writing Studio, EmDash removed from adamslaker.dev
source: ideas.md (brainstorm 2026-12-26, status complete)
date: 2026-12-27
---

# Git-backed Writing Studio, EmDash removed from adamslaker.dev

Key: **[U]** user decision. **[A]** coach suggestion the user accepted, either on its own or as part of the committed direction and the accepted MoSCoW. **[S]** coach suggestion that fits the direction but the user never confirmed it.

## Problem and the real job

- The brief asked how to edit production EmDash content from the laptop. The real job is different: write and edit on his own machine, because it is a one-person site. [U]
- The root constraint: studio agents run on the local Claude Code login, so writing has to happen on the laptop. That is why every option that reaches into production (PR #86 dev:prod, a proxy portal, part B live edit) felt wrong. [A]
- He does not need the production admin. He kept it for mobile but expects never to use it. [U]

Themes [U]:
1. Building in public. Seeds, drafts and posts are public in the repo on purpose.
2. Using the subscriptions he already has locally.
3. Giving agents as much context as possible to learn his writing.

Labeled commits serve all three with one mechanism: they are public by default, need no server, and give the richest learning context. [A]

## Committed direction

Remove EmDash from adamslaker.dev and build a standalone, git-backed Writing Studio. [U] Posts are Markdown in the repo. Publish = merge the PR, Cloudflare deploys on merge, and the site has no CMS at runtime. [A]

Why EmDash is a bad fit here:
- EmDash is proven to him as a CMS, and he deploys fast enough not to need one on his own site. [U]
- A production-hosted CMS forces the studio to reach into production (passkeys, localhost, prod tokens, Portable Text round trips). Git removes all of that and gives free revision history, PR review and a simpler learning loop. [A]

Tension that keeps the $49 tier on a hosted CMS: on LocalTech Labs client sites the client writes in the production admin ($29/mo basic + maintenance, $49/mo CMS with the client keeping their own content). [U] Clients have no local subscription, so a client-facing studio would need API billing. The $49 tier stays on a real CMS such as hosted EmDash, and the EmDash lab moves off this site. [A]

## Design decisions

- **Post folder model.** One folder per post holding the seed, notes and post, so agents can learn from how it changed. [U] Inside it: a working `post.md` plus `seed.md` and `notes.md`. Separate `draft.md`/`final.md` files are not needed, because the labeled commit history carries the agent-to-human delta. [A] The folder replaces `digital-garden/`, `blog-drafts/` and `blog-finals/`. [A]
- **Stage lifecycle.** Draft is one stage in the garden's seed lifecycle (seed -> ... -> draft -> published), kept as a frontmatter field. [U] The site renders only folders at the published stage, so earlier stages merge safely and stay hidden. [A]
- **Images.** Originals live in R2 long term, and posts link to them. [U] The studio uploads to the existing `MEDIA` bucket with an R2 token kept in `.dev.vars`, and Cloudflare image transforms make the card and share sizes. [A]
- **Studio encapsulation.** A dev-only page in this Astro app, encapsulated so it can become its own app later. [U] The core is a framework-agnostic package (server + React UI) with a thin Astro integration that adds the route only under `astro dev`. `check-no-studio` keeps it out of builds. [A]
- **`.writing-studio/` gitignored.** Panel and session working state live there. [U]
- **Every save is a commit.** Agents learn from the change history, with each change labeled agent or human. [U]
- **Path-scoped commits.** Studio commits touch only `posts/<slug>/` (`git commit -- <path>`), so unrelated work in the tree never leaks into a post commit. Agents may write only inside the post folder. Code and site fixes go through normal commits (`finish-writing`). [A]
- **Trailers** on every studio commit, read by the learning skills with `git log` [A]:
  - `Studio-Author: agent|human`
  - `Studio-Step: writing|drafting|...`
  - `Studio-Agent: drafter|panel|<shaper>`
- **Human-before-agent commit gate.** Before any agent runs, the studio commits pending human edits in the post folder as human. Agent output lands as its own commit, and human tweaks after it are a new commit. Accepting a suggestion with edits makes two commits. [A] The learning signal is any human commit that follows an agent commit, at every stage and on every revision. [A]
- **Draft PR on first save.** It can merge before the post is final. [U]
- **Push on step change.** A save is a local commit. Pushes to the PR happen on a step change or an explicit Sync, so the PR timeline reads as steps. [A]
- **Studio step flow.** The UI has explicit process steps (writing, then drafting, ...), and the post moves through them. [U]
- **Must-replace EmDash features** [U]: image upload and resizing, tags, revision history, rich editor. Scheduling is not used now but may be wanted later.
  - Revision history = the post's commits, shown with a diff. [A]
  - Tags = a frontmatter array plus a controlled list (for example `content/tags.json`) that the studio autocompletes from. Tag pages are generated at build. [A]
  - Rich editor = Markdown-native WYSIWYG (Milkdown or Tiptap with a Markdown serializer), so there is no Portable Text round trip. [S]
  - Scheduling = `publishAt` in frontmatter plus PR auto-merge or a daily GitHub Actions rebuild. [S]

## Scope (MoSCoW, accepted as proposed [U])

Ordering constraint: the studio is an EmDash plugin today, so EmDash is removed last.

- **Slice 1, Must:** the site runs on post files. Blog pages, RSS and `/blog/<slug>.md` build from repo Markdown, not D1.
- **Slice 2, Should:** the standalone studio, carrying over the design decisions above.
- **Slice 3, Could:** remove EmDash (worker, cron, D1/admin), garden migration, a "How this post was written" lifecycle page, tags, scheduling.
- **Won't (now):** EmDash demo site, the studio as a standalone app, git-notes attribution for mixed commits.

PMI minuses to plan for: the studio must leave EmDash plugin hosting; the worker, blog, RSS, `.md` route and cron need rewriting; 2 posts and their images need migrating; part of #90 is thrown away. [A]

## Required before or at the start of slice 2 [U]

Design and prototype the studio UX with the UX agent (Sally, `bmad-agent-ux-designer`) and Claude Design. Open question for that session: the step flow (writing -> drafting -> ... -> publish) and what agents and Adam each do at every step.

## Loose ends [U]

- Close PR #86 (dev:prod) unmerged.
- Close PR #90 (studio production target). Carry the target display, Drafts tab and PR opening into the new studio by hand. The Drafts tab becomes the studio's post list, a read of `posts/`. [A]
- Drop part B from `_bmad-output/deferred-work.md`.
- EmDash lab on a demo client site: parked until the first $49 client.

## Open questions

- The studio step flow and who does what at each step (see above).
- Tags and scheduling: the user listed tags as must-replace, but the MoSCoW puts tags in slice 3. What do posts do for tags between slice 1 and slice 3?
- Do posts migrated in slice 1 move to the folder model then, or only in the slice 3 garden migration?
- Where is "published" stored: only the stage field, or also a tag on the publish commit?
- Does the site get an in-progress or drafts page, and should the lifecycle page show what the agents learned? [S]
- Optional build-in-public post: "I built a CMS plugin, then removed the CMS." [S]
