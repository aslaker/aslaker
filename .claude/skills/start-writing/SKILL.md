---
name: start-writing
description: Set up a fresh Orca worktree from the latest main for writing one blog post from its post folder in posts/, lock the post's slug (renaming the folder through a PR on main first when the shaped title gives a better one), start the dev server and hand over the Writing Studio at /studio. Use when Adam says he wants to write, draft or work on a blog post, seed or idea, or runs /start-writing with a slug or topic. One worktree is one post.
---

# Start Writing

Give Adam a ready Writing Studio in a new Orca worktree, on its own `blog/<slug>` branch from the latest `main`, for one post folder, `posts/<slug>/`. `posts/README.md` (the outside agent guide) describes the folder, the stages and the trailers; this skill follows it.

The argument is a slug, a title or words from a seed. It may be empty.

## Steps

1. **Pick the post.** Read the post folders from `origin/main`: `git fetch origin main`, then `git ls-tree -d --name-only origin/main posts/`, and for each folder `git show origin/main:posts/<slug>/post.md` (or `seed.md` when there's no `post.md`). Take `stage` and `title` from the front matter, and from `post.md` when both files exist. Skip posts whose `stage` is `published`.
   - **No argument:** list the posts and ask which one: `draft` first, then `ready`, `growing` and `seed`. One line each: title (or the slug when there's no title), slug, stage, and for seeds the start of the `## Seed` sentence. Mark posts missing a title, point or audience as "needs shaping first". If there are more than four, show a numbered list and let Adam answer with a number or a name. Also offer "something new", which sends him to `blog-router` to plant it first. Wait for the answer.
   - **An argument:** match it against the slug, `title` or `## Seed` text. One match: use it. Several: list just those and ask. None: say the studio writes from post folders, and offer the closest ones or planting it with `blog-router`.

   The folder name is `<slug>`. If the branch `blog/<slug>` already exists (`git ls-remote --heads origin blog/<slug>`, or locally), the post is already in progress: tell Adam and offer to open that worktree instead of making another.

2. **Lock the slug.** The slug is locked from here on: the studio never renames a folder. Make a slug from the post's title: lowercase, letters and digits kept, everything else a single hyphen, trimmed of hyphens at both ends (`^[a-z0-9][a-z0-9-]*$`). A seed usually has no title yet: then propose a short slug (a few key words) from its `point`, or else its `## Seed` sentence, and offer it the same way.
   - **Same as `<slug>`:** say the slug is `<slug>` and go on.
   - **Different:** offer it: "The title (or the seed) gives `<new-slug>`. Rename `posts/<slug>/` to it before you start? The slug can't change after this." Wait for the answer. If Adam keeps the old slug, or names another valid one, use that.
   - **Renaming:** first check `git ls-tree -d origin/main posts/<new-slug>` and `git ls-remote --heads origin blog/<new-slug>`. If either exists, stop and say the new slug is taken. Otherwise rename on `main` through a PR, from a temporary worktree so neither the worktree Adam is in nor the main checkout changes:
     ```bash
     tmp=$(mktemp -d)
     git worktree add -q -b "rename/<slug>-to-<new-slug>" "$tmp" origin/main
     git -C "$tmp" mv "posts/<slug>" "posts/<new-slug>"
     git -C "$tmp" commit -m "Rename post <slug> to <new-slug>" \
       --trailer "Studio-Author: agent" \
       --trailer "Studio-Agent: start-writing" \
       --trailer "Studio-Step: <step>" \
       --trailer "Studio-Post: <new-slug>"
     git -C "$tmp" push -u origin HEAD
     gh pr create --repo aslaker/aslaker --head "rename/<slug>-to-<new-slug>" --base main \
       --title "Rename post: <slug> to <new-slug>" \
       --body "Locks the slug before writing starts. Opened by /start-writing."
     ```
     Right after `gh pr create`, `gh pr checks <pr>` can say "no checks reported" before any check registers. That means not yet, not a failure: retry every 10 seconds for up to a minute until checks appear, then run `gh pr checks <pr> --watch`.
     `<step>` is the step the post's stage opens at: `seed` for `seed` or `growing`, `draft` for `ready`, `revise` for `draft`. A normal PR gets auto-merge from the auto-merge workflow. After the checks pass, wait for the merge: `gh pr view <pr> --json state --jq .state` every 15 seconds, for up to about 5 minutes, until it reads `MERGED`. Then `git fetch origin main`, `git worktree remove "$tmp"` and `git branch -D "rename/<slug>-to-<new-slug>"`, and use `<new-slug>` as `<slug>` from here on.
     If the push, the PR, a check or the merge fails, or the PR is still open after the wait, stop and say why, with the PR link when there is one. Don't create the writing worktree on the old slug. On any failure, remove the temporary worktree and delete the local branch (`git branch -D "rename/<slug>-to-<new-slug>"`), so the next run can create it again. If the PR is still open, tell Adam it's open with auto-merge on, so it may still merge by itself, and ask whether to keep waiting or close it (`gh pr close <pr> --delete-branch`).

3. **Create the worktree.** Run the Orca CLI (`$ORCA_CLI_COMMAND`, else `orca`) on the latest `main`, which now holds the renamed folder:
   ```bash
   git fetch origin main
   orca worktree create --repo name:aslaker --name "blog-<slug>" --branch "blog/<slug>" --base-branch origin/main --json
   ```
   Take the worktree's path from the JSON.

4. **Copy Adam's local files in.** Both are optional; skip each one silently when its source is missing. Never print either file.
   - `~/.config/adamslaker.dev/dev.vars` to `<worktree>/.dev.vars`
   - `~/.config/adamslaker.dev/agents.json` (personal agent settings) to `<worktree>/.studio/agents.json`, after `mkdir -p "<worktree>/.studio"`

   Then confirm `git -C "<worktree>" status --short` lists neither (both are gitignored).

5. **Install.** `npm ci` in the worktree.

6. **Pick a port.** Use 4321 if nothing listens on it (`lsof -iTCP:4321 -sTCP:LISTEN`), otherwise the first free port from 4322 up.

7. **Start the dev server.** Run `npm run dev -- --port <port>` in the worktree in the background (an Orca terminal in that worktree when you can, so Adam can see and stop it). Wait until `http://localhost:<port>/` answers, up to about two minutes. If it doesn't, show the last lines of its output and stop.

8. **Hand over.** Tell Adam, briefly:
   - the worktree and branch (`blog/<slug>`), and that the slug is locked
   - the rename PR, if step 2 made one
   - the studio link: `http://localhost:<port>/studio`. It lists every post in `posts/` with this worktree's post pinned at the top. Adam edits and saves that post there: ⌘S commits it, and the first save pushes the branch and opens the draft PR. Clio and the Skeptic propose the title, point and audience in Shape, and the Drafter and the panel work in Draft. In Revise he selects text to ask the Editor, the Skeptic or the Drafter about it, and History (`H`) shows, compares and restores the post's versions. In Finish he fills in the description, excerpt, tags, hero and alt text, and Publish commits, pushes and marks the PR ready, so auto-merge lands the post. `/finish-writing` then adds any new tags to the tag list and stops the dev server
   - the post's stage and where the studio will open it (Seed, Draft or Revise), and whether it needs shaping first (missing title, point or audience)
   - whether `.dev.vars` and `.studio/agents.json` were copied in or skipped

## Rules

- Never commit, print or copy `.dev.vars` or `agents.json` anywhere except into the new worktree.
- Don't touch the worktree Adam is in now or the main checkout; all work happens in the new worktree and the temporary rename worktree.
- `main` only takes PRs. The rename goes through a PR, never a direct push.
- Every commit this skill makes in `posts/` carries `Studio-Author: agent`, `Studio-Agent: start-writing`, `Studio-Step` and `Studio-Post: <slug>`.
- Never move or delete files in `digital-garden/`, `blog-drafts/` or `blog-finals/`.
- Code fixes Adam makes while writing belong on `blog/<slug>` too.
