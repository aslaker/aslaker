# Published LinkedIn posts

Drop a post here after you publish it, and the "Learn LinkedIn Style" workflow learns from it on the next push to `main`.

1. Paste the post text exactly as you published it into a new file.
2. Name it after its draft, if it had one. A post made from `linkedin-drafts/2026-01-18-four-days-shipping.md` goes in `linkedin-finals/2026-01-18-four-days-shipping.md`.
3. For a post you wrote from scratch, use the date and a short slug, like `2026-12-07-site-refresh.md`. It becomes a voice example in `SAMPLES.md`.
4. Commit it to `main` (the GitHub web editor works fine).

What happens next:

- A post with a matching draft is compared to that draft, and the differences go into `.claude/skills/writing-style/feedback/`.
- `LEARNED.md` is rebuilt. Habits seen 3 or more times are applied to every future draft. Rarer ones wait under "Emerging Patterns" until you move them up.
- Files here are never deleted, so this folder doubles as your record of what you published.

This repo is public, so only drop posts you've already published.
