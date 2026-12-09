# Published LinkedIn posts

Drop a post here after you publish it, and the "Learn LinkedIn Style" workflow learns from it once the PR that adds it is merged.

1. Paste the post text exactly as you published it into a new file.
2. Name it after its draft, if it had one. A post made from `linkedin-drafts/2026-01-18-four-days-shipping.md` goes in `linkedin-finals/2026-01-18-four-days-shipping.md`.
3. For a post you wrote from scratch, use the date and a short slug, like `2026-12-07-site-refresh.md`. It becomes a voice example in `SAMPLES.md`.
4. Open a PR to `main` with it (in the GitHub web editor, pick "Create a new branch and start a pull request") and merge it. `main` only takes changes through PRs.

What happens next:

- A post with a matching draft is compared to that draft, and the differences go into `.claude/skills/writing-style/feedback/`.
- `LEARNED.md` is rebuilt. Habits seen 3 or more times are applied to every future draft. Rarer ones wait under "Emerging Patterns" until you move them up.
- All of that lands in a "Learned from your published LinkedIn posts" PR that opens with a short summary of what changed in your voice rules. Merge it to apply the rules, or close it to drop them.
- Files here are never deleted, so this folder doubles as your record of what you published.

This repo is public, so only drop posts you've already published.

## Drafts for blog posts

LinkedIn drafts are only made automatically for new blog posts, not for merged PRs. For a post about a code change, run `/linkedin-post` yourself.

Every Monday, and whenever you run it by hand from the Actions tab, the "Draft LinkedIn Posts From Blog" workflow checks the blog for posts published since its last weekly run that have no LinkedIn draft yet. In a week with no new post it drafts nothing, and it never redrafts an older post unless you name its slug when you run it by hand. For each one it opens a PR that adds a short teaser to `linkedin-drafts/`, ending with a link to the post, so readers go to adamslaker.dev for the rest. Its final goes here like any other, named after the draft ID in that file.
