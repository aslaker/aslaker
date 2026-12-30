# Digital garden

> New ideas now go to `posts/<slug>/seed.md`; see [`posts/README.md`](../posts/README.md). Ideas already here are still tended here.

Blog ideas for adamslaker.dev, kept in public. An idea starts as one sentence and grows here, a little at a time, until it's ready to become a post.

## Guiding idea

Every post ties back to an old idea, then calls out what's actually new. If there's no old idea, say it's something new. See [_guiding-idea.md](_guiding-idea.md).

## How an idea grows

Each idea is one Markdown file with a `stage` in its front matter.

| Stage | What it has | What happens next |
| --- | --- | --- |
| `seed` | One sentence: a problem you solved, an opinion, a question someone asked | Nothing yet. Plant freely, most seeds stay seeds |
| `growing` | A working title, plus notes as they come | Add to it whenever something new fits |
| `ready` | A working title, the main point and who it's for | Write it as a draft in EmDash |
| `published` | The post's slug in `post` | Nothing. The file stays as the record of where the post came from |

About once a week, pick the best seeds and shape them: give each one a working title, the main point in one sentence and the reader it's for. An idea with all three is `ready`.

## Planting a seed

1. Copy `_template.md` to a new file named for the idea, like `nobody-reads-the-runbook.md`. A rough name is fine; it doesn't have to match the post's slug.
2. Write the one sentence under `## Seed` and set `planted` to today.
3. Commit it on a branch and open a PR (`main` only takes PRs). The GitHub web editor's "Propose changes" does this in one step.

You can also just tell Claude the idea and ask it to plant it. Claude uses the `blog-router` skill (`.claude/skills/blog-router/`), which plants ideas here on a PR that merges itself, and saves full drafts to `blog-drafts/` on a draft PR that waits for you.

## Front matter

```yaml
---
stage: seed          # seed, growing, ready or published
planted: 2026-12-08  # the day the seed went in
tended: 2026-12-08   # the last day you added to it
title:               # working title, from growing on
point:               # the main point, in one sentence
audience:            # who it's for
post:                # the EmDash slug, once published
---
```

Leave a field empty until the idea gets there. Update `tended` whenever you add to an idea, so the ones gathering dust are easy to spot.

## How it fits with the rest of the repo

- **`digital-garden/`** is where ideas live before there's a post.
- **`blog-drafts/`** holds a post's untouched first draft once Claude writes one, for the writing-style learning loop.
- **EmDash** is where the post itself gets written and published.

When an idea is published, set its `stage` to `published` and fill in `post`. Don't delete the file.

This folder isn't shown on the site. The repo is public, so anything planted here can be read by anyone. Keep client names and anything private out of it.
