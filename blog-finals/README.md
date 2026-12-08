# Published blog posts

The "Capture Blog Finals" workflow (`.github/workflows/blog-capture.yml`) fills this folder. Every Monday morning, and whenever you run it by hand from the Actions tab, it reads each post published on adamslaker.dev as Markdown (`/blog/<slug>.md`) and opens a PR that saves it here as `<slug>.md`.

1. **Review the PR.** It shows exactly what went live.
2. **Merge it.** That runs "Learn Blog Style" (`/learn-blog-finals`), which compares the post with its first draft in `blog-drafts/`, writes an analysis to `.claude/skills/writing-style/feedback/blog-<slug>/`, rebuilds `LEARNED.md` and opens a learning PR. Its description sums up what changed in your voice rules. Merge it to apply them to future drafts.
3. **Edit a post later?** The next run opens or updates a PR with the new version, so the history stays in git.

A post with no draft in `blog-drafts/` is one you wrote yourself. It's saved as a voice example instead.

Files here are never deleted, so this folder doubles as your record of what you published.
