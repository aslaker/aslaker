# LinkedIn Post Draft

**PR:** #57 - Skip the LinkedIn draft for blog idea PRs
**Generated:** 2026-12-08
**Draft ID:** 2026-12-08-skip-blog-idea-prs

---

My automation wrote a LinkedIn post about my to-do list.

Every merged PR on my site triggers a workflow that drafts a LinkedIn post. It's been great. Until I started saving blog ideas as Markdown files in a digital garden folder. Merge a PR with a new idea, and the bot cheerfully drafted a post about it.

I'd already fixed this once. PRs that only add drafts or published posts get skipped. Same bug, new folder.

The fix was one line: add the folder to a grep pattern in the skip check. If every changed file lives in an ignored folder, no draft. If the PR also touches src/, it still gets one. I tested both cases locally before merging.

Here's what I keep relearning: every time you add a new kind of file to a repo, ask which automations will see it. Mine all trigger on "a PR merged," and "a PR merged" doesn't mean "something worth talking about happened."

What's an automation of yours that fired on something it shouldn't have?

---

**Suggested hashtags:** #buildinpublic #githubactions
**Suggested posting time:** morning CT

---

## Capture Your Final

After you edit and publish, save the published text as `linkedin-finals/2026-12-08-skip-blog-idea-prs.md` and merge it to main in a PR. The "Learn LinkedIn Style" workflow learns from it automatically.
