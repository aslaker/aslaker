---
name: update-site-data
description: Add, change or remove content in src/data/site-data.ts for adamslaker.dev - projects, the hero, services, consulting copy, social links and interests - from a plain-language description. Use whenever Adam wants to add a project, change a project's phase or links, or update any site copy that lives in site-data.ts. Blog posts are not here; they live in posts/<slug>/post.md.
argument-hint: "[projects | hero | services | interests | ...]"
---

# Update Site Data

Turn Adam's plain-language description into a typed edit to `src/data/site-data.ts`, which holds all the site's content except blog posts.

`$ARGUMENTS` may name a section. With none, work out the section from his message, and ask only if it's unclear.

## Process

1. **Read** `src/data/site-data.ts` and the matching interfaces in `src/types/index.ts`, so the edit matches the current shape and style (tabs, double quotes, trailing commas).
2. **Get what's missing.** For a new entry, ask once for anything the type requires that he hasn't given and you can't sensibly default. For an update, list the existing entries by title if he hasn't said which.
3. **Edit** only the entry and fields he asked about. New projects go in the `projects` array where he says, or at the end. For projects, `references/project-fields.md` maps his words to fields and phases.
4. **Verify** with `npm run check` and `npm run test:run`, and fix anything they catch.
5. **Report** the entry as it now reads, in a few lines. If the projects changed, the PR Validation workflow's `sync-readme` run updates the README project list on the pull request; locally, follow `.claude/skills/sync-readme/SKILL.md`.

## Blog posts

Blog posts live in `posts/<slug>/post.md` (Markdown with front matter, read by the `posts` content collection), not in `site-data.ts`; the `writings` export there is always empty. To add or change a post, edit its `post.md`; only `stage: published` posts appear on the site. Don't add posts to `writings`.
