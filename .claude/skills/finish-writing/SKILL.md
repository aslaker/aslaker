---
name: finish-writing
description: Finish a blog post's writing worktree around its publish - add the post's new tags to src/data/tags.json in a commit of its own, ship any code fixes on the PR the Writing Studio opened, and stop the dev server. Use when Adam says he's done writing, has published from the studio, asks to add a post's tags to the list, or runs /finish-writing in a worktree that /start-writing made.
---

# Finish Writing

The Writing Studio at `/studio` commits the post, pushes the `blog/<slug>` branch, opens the draft PR and, on Publish, marks it ready. This skill does what the studio never does: it changes files outside `posts/<slug>/`. Run it in the worktree `/start-writing` created, before Adam publishes when the preflight says a tag isn't on the list, or after.

## Steps

1. **Check where you are.** `git symbolic-ref --short HEAD` must be `blog/<slug>`, and `posts/<slug>/post.md` must exist. If not, stop: this skill only finishes a writing worktree. When a merge or a rebase is in progress (`git status`), stop and say so.

2. **Look at the state.** Run `git status --short`, `git fetch origin main` and `gh pr list --head blog/<slug> --state all --json number,url,state,isDraft`.
   - Uncommitted changes in `posts/<slug>/` are Adam's unsaved work. Leave them alone: he saves them in the studio with ⌘S. Say so in the summary.
   - The studio opens the PR on the first save. An open one is the PR for step 5. With none, see step 5.
   - Never stage `.dev.vars`, `.studio/`, `.wrangler/`, `.env*` or anything that looks like a secret; if one shows up as untracked, stop and say so.

3. **Add new tags to the list.** Read `tags` from the front matter of `posts/<slug>/post.md`, and the list in `src/data/tags.json`, a JSON list of texts. A missing file is an empty list. A file that isn't a list of texts: stop and say so.
   - New tags are the post's tags that aren't on the list, compared without case. With none, go on to step 4.
   - Show Adam the new tags with the closest ones on the list, in case one is a typo or a second name for the same thing. If he wants another tag, he changes it in Finish; never edit the post here.
   - Add the new ones as the post has them, each in its alphabetical place, change no other entry, and write the file with two-space indentation and a newline at the end.
   - Commit only that file: `git add src/data/tags.json`, then `git commit --only -m "Add tags: <tag>, <tag>" -- src/data/tags.json`. No `Studio-` trailers: this isn't a studio commit. Check with `git show --stat --format=%s HEAD` that it touches nothing in `posts/`.

4. **Commit code fixes**, if Adam made any while writing (changed files outside `posts/` and `src/data/tags.json`). List them for him, stage exactly those files, and commit them as `fix: <what changed>` with `git commit --only`. Run `npm run test:run` first when they change code.

5. **Push**, when steps 3 or 4 made a commit: `git push -u origin HEAD`. Never force.
   - **An open PR**, draft or ready: it has the commits now. If it's ready, auto-merge waits for the new checks.
   - **The PR merged already:** the commits need their own PR. Open one with `gh pr create --base main --head blog/<slug>`, titled `Add tags from <slug>` or `Blog fixes: <title>`, and say in the body what's in it. A normal PR gets auto-merge.
   - **No PR yet:** leave it to the studio. The next save there, or Publish, opens it. Without a commit of the post there's nothing to review.

6. **Stop the dev server** running in this worktree (the `npm run dev` process or Orca terminal started by `/start-writing`), but only once the post is published (`stage: published` in `post.md`, in a `Publish <slug>` commit) or Adam says he's done for now. The studio needs it. Auto-merge doesn't: the merge happens on GitHub.

7. **Tell Adam:** the PR link and its state, the tags added, the code fixes shipped, and anything left unsaved in the studio. If the post isn't published yet, the next step is Publish in the studio. After the merge, Cloudflare deploys it to `https://adamslaker.dev/blog/<slug>`, and Voice Learner compares it with the first draft. Offer to remove the worktree once the PR has merged (`orca worktree rm --worktree <id>`); removing it deletes the agent threads and unsaved edits in `.studio/`.

## Rules

- Never change a file in `posts/`: the studio's commits there are the record of who wrote what.
- Never merge, approve or mark a PR ready, and never set `stage: published`. Publishing is Adam's click in the studio, and auto-merge merges.
- Never amend, rebase or force-push the branch: its commits reach `main` as they are.
- The repo is public: nothing private, no secrets, no client names in what you commit or write in the PR.
