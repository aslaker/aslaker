# Digital garden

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
listed:              # optional; false keeps the file off /garden
---
```

Leave a field empty until the idea gets there. Update `tended` whenever you add to an idea, so the ones gathering dust are easy to spot.

## How it fits with the rest of the repo

- **`digital-garden/`** is where ideas live before there's a post.
- **`blog-drafts/`** holds a post's untouched first draft once Claude writes one, for the writing-style learning loop.
- **EmDash** is where the post itself gets written and published.

When an idea is published, set its `stage` to `published` and fill in `post`. Don't delete the file.

## On the site

Every seed here is shown at [adamslaker.dev/garden](https://adamslaker.dev/garden), grouped by stage, with its notes at `/garden/<file name>`. `README.md`, files starting with `_` and any file with `listed: false` are left out. Links between seed files become links between garden pages; other relative links go to the file on GitHub. The repo is public and so is the garden, so keep client names and anything private out of it.

The home page also says what Adam is thinking about ("Adam's actively thinking about…" or "Adam was last thinking about… 2 hours ago"), and the blog has a "Growing in the garden" strip.

### Live status: the `garden_status` collection

The live part comes from EmDash, not from these files. The hidden `garden_status` collection (in `seed/seed.json`) has one entry per seed, whose slug is the seed's file name, with two fields:

- `last_thought_at`: when the seed was last worked on. Without an entry, the site uses the file's `tended` date.
- `active_until`: while this is in the future, the seed shows as "thinking now". It fades on its own when the time passes.

Titles and text always come from the files here; the site reads only these two dates, and ignores entries whose slug isn't a listed seed. The site has no write endpoint of its own: writes go through EmDash, with its own auth. `GET /api/garden/status` returns every seed's status as JSON (cached for 30 seconds).

### Telling the site what you're thinking about

Any agent can do it, with an EmDash personal access token (admin: Settings > API tokens) that has `content:read` and `content:write`, on a user whose role can edit published content (Editor or above). Nothing does it automatically.

- **Helper script:** `EMDASH_URL=https://adamslaker.dev EMDASH_TOKEN=... node scripts/garden-ping.mjs <slug>` marks the seed as thinking now for 15 minutes (`--minutes N` to change it). Run it again with `--done` when you finish, so it reads "last thinking about". Ping again every so often during a long session.
- **REST:** `GET /_emdash/api/content/garden_status/<slug>` returns the entry's `id` and `_rev`; then `PUT /_emdash/api/content/garden_status/<id>` with `{ "_rev": "...", "data": { "last_thought_at": "<now>", "active_until": "<now + 15 min, or null>" } }` and `Authorization: Bearer <token>`. The change is live right away; there's no separate publish.
- **MCP** (EmDash's server at `/_emdash/api/mcp`, signed in with OAuth or the same token): call `content_get` with `collection: "garden_status"` and `id: "<slug>"` to get `_rev`, then `content_update` with the same `collection` and `id`, that `_rev`, and `data` holding the two fields.

### New seeds need an entry

A seed shows on the site as soon as its file is deployed, but it can't be marked active until it has a `garden_status` entry. After a deploy that adds seeds, run `node scripts/garden-sync.mjs` (a dry run that lists what's missing), then `node scripts/garden-sync.mjs --apply`, with the same `EMDASH_URL` and `EMDASH_TOKEN`. It creates and publishes an entry for each listed seed that lacks one, and leaves existing entries alone.

The `garden_status` collection itself comes from `seed/seed.json`, which doesn't apply on deploy. Add it once per environment through the admin setup or the seed command.
