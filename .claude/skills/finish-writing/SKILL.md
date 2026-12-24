---
name: finish-writing
description: Ship a blog post's writing worktree after the Writing Studio hand-off - push any code fixes to the first-draft PR the studio opened (or, when it couldn't, commit the untouched first draft from blog-drafts/, the garden file's post link and the fixes on the post's blog/<slug> branch and open the PR), and stop the dev server. Use when Adam says he's done drafting, has created the EmDash draft, or runs /finish-writing in a worktree that /start-writing made.
---

# Finish Writing

Get this post's first draft onto `main` before Adam publishes, so the voice-learning loop can compare the published post with it. Run in the worktree `/start-writing` created, on its `blog/<slug>` branch.

## Steps

1. **Check where you are.** The current branch must start with `blog/`. If it doesn't, stop: this skill only ships a writing worktree.

2. **Check the hand-off happened.** Look for:
   - a new `blog-drafts/<post-slug>.md` with `source: writing-studio` and a `garden:` field in its front matter
   - that garden file in `digital-garden/` with `post:` filled in

   If neither exists, the studio hasn't run "Create EmDash draft" yet. Tell Adam and stop, unless he says to ship code changes alone. If `.studio/sessions/<slug>/session.json` has a `handoff` with an EmDash post id, note it for step 5, along with its `emdashUrl` (the EmDash the post went to; missing means the local one) and whether it says `recovered: true` (an earlier attempt had already created the post, and the studio finished from it).

   Also note `handoff.pr`. The studio commits the first draft and garden link, pushes and opens the PR itself after the hand-off:
   - `pr.url`: the PR is open already (`existing: true` means it found one open for the branch). Don't open another PR and don't commit the first draft or garden file again; in steps 4 and 5 only commit and push the remaining code fixes, if any, to the same branch.
   - `pr.error`: the studio couldn't open it (the reason says why). Fix the cause if it's yours to fix (for example, tell Adam to run `gh auth login`), then either click Retry in the studio or carry on with steps 4 and 5. If the push or gh step failed, the studio already committed the first draft and garden file: when `git log origin/main..HEAD -- <first-draft file> <garden file>` shows a commit, skip the first-draft commit in step 4, commit any code fixes as `fix: <what changed>`, then `git push -u origin HEAD` and continue to step 5. Before opening a PR, check `gh pr list --head <branch> --state open` so you never open a second one.
   - no `pr`: the hand-off predates this, so follow steps 4 and 5 as written.

3. **Check what will ship.** Run `git status --short` and `git diff --stat origin/main`. Never stage `.dev.vars`, `.studio/`, `.wrangler/`, `.env*` or anything that looks like a secret; if one shows up as untracked, stop and say so. Never change an existing file in `blog-drafts/`: those are write-once first drafts. List any other changed files (code fixes) for Adam in the summary.

4. **Commit and push.** With `handoff.pr.url` set, stage only the code changes from step 3 (skip this step when there are none), commit them as `fix: <what changed>` and `git push`; the PR picks them up. Auto-merge may have merged it already (`gh pr view <url> --json state`); then open a new PR for the fixes alone, titled `Blog fixes: <title>`. When the first draft and garden file are already committed on the branch (`git log origin/main..HEAD -- <both paths>` shows a commit), skip that commit: commit any code fixes as `fix: <what changed>`, then `git push -u origin HEAD`. Otherwise stage the first-draft file, the garden file and the code changes from step 3, commit as `blog: first draft of "<title>"` (add a second line naming any code fixes), and `git push -u origin HEAD`.

5. **Open the PR** into `main` with `gh pr create`, unless `handoff.pr.url` is set (then the PR is that URL; if code fixes went in, add a line about them to its body with `gh pr edit`):
   - title: `Blog draft: <title>`
   - body: the first-draft file's path, the garden idea, the post's editor link (`<emdashUrl>/_emdash/admin/content/posts/<id>` when the hand-off record has `emdashUrl`, such as `https://adamslaker.dev/_emdash/admin/content/posts/<id>` for production; without `emdashUrl`, say the draft is only in the local EmDash), and the code changes, if any
   - end: "Merging puts the first draft on main, so Voice Learner can compare it with the published post."

   The repo's auto-merge workflow merges it once checks pass.

6. **Stop the dev server** running in this worktree (the `npm run dev` process or Orca terminal started by `/start-writing`).

7. **Tell Adam:** the PR link (the studio's or yours), the editor link, and next steps: polish and publish in the EmDash editor; Voice Learner picks the post up after it goes live. Offer to remove the worktree once the PR has merged (`orca worktree rm --worktree <id>`); removing it deletes the local drafting session in `.studio/`.

## Rules

- Don't merge, approve or mark anything ready; auto-merge handles it.
- The repo is public: nothing private, no secrets, no client names in what you commit or write in the PR.
