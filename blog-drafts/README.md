# Blog post first drafts

> New drafts now go to `posts/<slug>/post.md` with `stage: draft`; see [`posts/README.md`](../posts/README.md). The files here stay as they are.

Every blog post Claude drafts for adamslaker.dev is saved here first, untouched, before any edits. The "Learn Blog Style" workflow later compares it with the version you actually published and teaches the writing-style skill what you changed.

- **Name:** the slug you plan to publish it under, like `the-patterns-didnt-change-the-speed-did.md`. If the slug changes in EmDash, the learner still matches the draft by its title.
- **Front matter:** `title`, `created` (date) and `source` (how it was made), then the post in Markdown.
- **Don't edit these files.** Edit the post in EmDash. The draft here has to stay the first draft for the comparison to mean anything.

This repo is public, so a draft here can be read before the post goes live.

Claude saves drafts here with the `blog-router` skill, on a GitHub draft PR so nothing merges before you've read it. Ideas that aren't posts yet go in `digital-garden/` instead.

See `.claude/skills/writing-style/README.md` for the whole loop.
