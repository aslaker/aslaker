# Posts: the outside agent guide

Every blog post on adamslaker.dev lives in its own folder here, from the first seed to the published post. This guide tells any agent (Claude Duet through `blog-router`, or anything else) how to plant a seed or hand over a draft so the Writing Studio can pick it up and the learning loop can read its history.

The repo is public. Anything committed here can be read by anyone, even when the site hides it. Keep client names, prospects' names and anything private out.

## The post folder

```
posts/<slug>/
  seed.md    # the idea: a seed sentence and notes (optional)
  post.md    # the post itself (optional until there's a title)
  notes.md   # loose notes, plain Markdown, no front matter (optional)
```

- **One folder is one post.** The folder name is the slug, and the post's URL is `/blog/<slug>`.
- **Slug rule:** lowercase letters, digits and hyphens, starting with a letter or digit (`^[a-z0-9][a-z0-9-]*$`). Make it short and descriptive, like `agent-hoarding`. It can change once, when Adam runs `/start-writing` and the shaped title gives a better slug; after that it's locked.
- **Never overwrite or delete another post's files.** Never rename a folder; only `/start-writing` does that.

## Stages

`stage` in the front matter says how far a post has come. It only moves up.

| Stage | What it has | Where the studio opens it |
| --- | --- | --- |
| `seed` | One sentence: a problem solved, an opinion, a question someone asked | Seed |
| `growing` | A working title, plus notes as they come | Seed |
| `ready` | A title, the main point and who it's for | Draft |
| `draft` | A full draft in `post.md` | Revise |
| `published` | Live on the site, with `publishedAt` | Revise |

Only `stage: published` posts appear on the site. Every other stage is a 404, and is left out of the blog list, the RSS feed and `llms.txt`. An outside agent never sets `published`; Adam publishes from the studio.

## Plant a seed

Write `posts/<slug>/seed.md`:

```markdown
---
stage: seed
planted: 2026-12-29
title:
point:
audience:
---

## Seed

One sentence: the problem, the opinion or the question.

## Notes

Where it came from, like "From a voice brainstorm on Dec 29, 2026. Quotes are Adam's words, lightly cleaned up from speech-to-text. Not a draft yet." Then the notes, in sections with `###` headings.
```

- `stage` is `seed`. Leave `title`, `point` and `audience` empty unless the material gives them; Adam shapes them in the studio.
- Quote Adam as he said it, and mark framing that came from an agent as the agent's.
- **Slug taken?** If `posts/<slug>/` exists and holds the same idea, add to it: new notes go under `## Notes` in its `seed.md` (or in `notes.md` when it has no `seed.md`), and nothing else changes. If it's a different idea, pick another slug.

## Hand over a draft

Write `posts/<slug>/post.md`:

```markdown
---
title: "The post's title"
stage: draft
point: "The main point, in one sentence"
audience: "Who it's for"
tags: []
---

The post in Markdown. No `# ` heading: the site shows the title above the body.
```

- `title` and `stage: draft` are required. `point`, `audience`, `description`, `excerpt` and `tags` are optional; leave out what you don't know. Never set `publishedAt`, `hero` or `heroAlt`; Adam sets those in Finish and Publish. With a hero, `heroAlt: ""` means the image is decorative, and no `heroAlt` line means nobody wrote the alt text yet, which keeps the post from being published. Tags come from `src/data/tags.json` when it has a fitting one; a tag that isn't on the list is allowed, and `/finish-writing` adds it later.
- **`post.md` already exists?** Stop and say so. Never overwrite it, and never pick a near-identical slug for the same post. Its history is the record of what Adam changed.
- If the draft grew from a seed in the same folder, keep `seed.md` as it is. The draft is committed as written, untouched: the learning loop reads that first commit as the first draft.

## Trailers

Every commit an agent makes in `posts/` carries four trailers, so History and the learning loop can tell agent text from Adam's edits:

| Trailer | Value |
| --- | --- |
| `Studio-Author` | `agent` |
| `Studio-Agent` | Your name, lowercase: `duet`, or the skill's name, like `start-writing` |
| `Studio-Step` | The step the studio opens the post at: `seed` for a seed, `revise` for a draft |
| `Studio-Post` | The slug |

Add them with `git commit --trailer`:

```bash
git add posts/agent-hoarding/
git commit -m "Plant seed: agent-hoarding" \
  --trailer "Studio-Author: agent" \
  --trailer "Studio-Agent: duet" \
  --trailer "Studio-Step: seed" \
  --trailer "Studio-Post: agent-hoarding"
```

Check them with `git log -1 --format=%(trailers)`. One post per commit, and only files in that post's folder.

## The PR

- `main` only takes PRs. Start from the latest `main` on a new branch, commit only the post folder, push and open a **normal** PR into `main`. The auto-merge workflow merges it once checks pass, with a merge commit, so the trailers reach `main`.
- A `stage: draft` post is hidden on the site, so a draft can merge on a normal PR too. It waits in `posts/` until Adam runs `/start-writing <slug>`.
- Title the PR `Plant seed: <slug>`, `Tend seed: <slug>` or `Blog draft: <title>`.

## Where the rest went

- `digital-garden/` and `blog-drafts/` hold older ideas and drafts. New ones come here. An idea already in `digital-garden/` is still tended there until it moves.
- The site reads only `posts/*/post.md`, through the `posts` content collection (`src/content.config.ts`, schema in `src/lib/posts.ts`).
- `npm run trailer-report` shows how many commits in `posts/` carry trailers, post by post.
