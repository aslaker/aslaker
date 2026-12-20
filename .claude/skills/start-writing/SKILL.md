---
name: start-writing
description: Set up a fresh Orca worktree from the latest main for writing one blog post, start the local EmDash dev server in it and open the Writing Studio. Use when Adam says he wants to write, draft or work on a blog post or garden idea, or runs /start-writing with an idea or topic. One worktree is one post; finish it with /finish-writing.
---

# Start Writing

Give Adam a ready Writing Studio in a new Orca worktree, on its own branch from the latest `main`, so the drafting session, the first-draft file, the garden link and any code fixes for this post ship together in one PR.

The argument is a garden idea (a file name in `digital-garden/`, its title, or words from it) or a new topic. It may be empty.

## Steps

1. **Pick the idea.** Read the garden from `origin/main` (`git fetch origin main`, then `git show origin/main:digital-garden/<file>` for each file `git ls-tree --name-only origin/main digital-garden/` lists), skipping `README.md`, `_template.md` and ideas whose `stage` is `published` or whose `post:` is filled in.
   - **No argument:** list the ideas and ask which one, ready ones first, then growing, then seeds, and the most recently `tended` first within each. One line each: title (or the slug when there's no title), stage, `tended` date, and for seeds the start of the `## Seed` sentence. Mark ideas missing a title, point or audience as "needs shaping first". If there are more than four, show them as a numbered list and let Adam answer with a number or a name. Also offer "something new", which sends him to `blog-router` to plant it first. Wait for the answer.
   - **An argument:** match it against the file name, `title` or `## Seed` text. One match: use it. Several: list just those and ask. None: say the studio drafts from garden ideas and offer the closest ones, or planting it with `blog-router`.

   The chosen file's name, without `.md`, is `<slug>`.

2. **Find the secrets file.** The studio needs `.dev.vars` with `EMDASH_TOKEN`. Its one source is `~/.config/adamslaker.dev/dev.vars` (outside every checkout, never committed). If it's missing, or has no non-empty `EMDASH_TOKEN=` line, stop and tell Adam how to make it: copy a working `.dev.vars` there, or create the token as `.dev.vars.example` describes. Never print the file's contents or the token. If it sets `EMDASH_URL` (for example `https://adamslaker.dev`), "Create EmDash draft" creates the post in that EmDash, so `EMDASH_TOKEN` has to be a token from that site; without it, the draft goes to the worktree's local EmDash. Check whether it's set without printing it, by the same rule the studio's `readDevVar` uses (optional leading whitespace and `export`, the last matching line wins, and an empty value or bare quotes count as unset). This prints only `set` or `unset`:
   ```bash
   node -e 'let v;for(const r of require("fs").readFileSync(process.argv[1],"utf8").split(/\r?\n/)){const m=/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(r);if(!m||m[1]!=="EMDASH_URL")continue;const q=/^(["\x27])(.*?)\1(?:\s+#.*)?$/.exec(m[2]);v=(q?q[2]:m[2].replace(/\s+#.*$/,"")).trim()||undefined}console.log(v?"set":"unset")' ~/.config/adamslaker.dev/dev.vars
   ```
   Say which EmDash the hand-off will use in step 9.

3. **Create the worktree.** Run the Orca CLI (`$ORCA_CLI_COMMAND`, else `orca`):
   ```bash
   git fetch origin main
   orca worktree create --repo name:aslaker --name "blog-<slug>" --branch "blog/<slug>" --base-branch origin/main --json
   ```
   Take the worktree's path from the JSON. If the branch already exists, the post is already in progress: tell Adam and offer to open that worktree instead of making another.

4. **Copy the secrets in.** `cp ~/.config/adamslaker.dev/dev.vars "<worktree>/.dev.vars"` and confirm `git -C "<worktree>" status --short` doesn't list it (it's gitignored).

5. **Install.** `npm ci` in the worktree.

6. **Pick a port.** Use 4321 if nothing listens on it (`lsof -iTCP:4321 -sTCP:LISTEN`), otherwise the first free port from 4322 up. EmDash's site URL follows the port, so nothing else changes.

7. **Start EmDash.** Run `npm run dev -- --port <port>` in the worktree in the background (an Orca terminal in that worktree when you can, so Adam can see and stop it). Wait until `http://localhost:<port>/` answers, up to about two minutes. If it doesn't, show the last lines of its output and stop.

8. **Set up the local admin.** Request `http://localhost:<port>/_emdash/api/setup/dev-bypass?redirect=/_emdash/admin` once. It applies the seed and skips passkey setup (dev server only). A fresh worktree has an empty local database; that's expected.

9. **Hand over.** Tell Adam, briefly:
   - the worktree and branch (`blog/<slug>`)
   - the studio link: `http://localhost:<port>/_emdash/admin/plugins/writing-studio/studio`, opened through the dev-bypass link above if the browser has no session yet
   - which garden idea it's for, and whether it needs shaping first (missing title, point or audience)
   - where "Create EmDash draft" will put the post: production when the secrets file sets `EMDASH_URL`, otherwise the local EmDash only
   - that "Create EmDash draft" also commits the first draft and garden link on `blog/<slug>`, pushes and opens the first-draft PR (the studio links it, or says why it couldn't, with Retry); `/finish-writing` is then only for code fixes, the dev server and the wrap-up

## Rules

- Never commit, print or copy `.dev.vars` anywhere except into the new worktree.
- Don't touch the worktree Adam is in now or the main checkout; all work happens in the new worktree.
- Code fixes Adam makes while writing belong on `blog/<slug>` too; `/finish-writing` commits and pushes them to the post's PR.
