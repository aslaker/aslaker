# LinkedIn Post Draft

**PR:** #55 - Draft LinkedIn posts for new blog posts, and move commands to skills
**Generated:** 2026-12-08
**Draft ID:** 2026-12-08-blog-post-drafts-and-broken-workflows

---

Two of my own automations had been failing for a while, and I didn't notice.

I was in the repo adding something new: a weekly job that reads my blog's RSS feed and drafts a LinkedIn teaser for each new post. Nothing gets posted. I edit the draft and publish it myself.

Then I looked at the older workflows I was building on top of:

→ "Learn LinkedIn Style" had never run once. The Claude Code action rejects push events, and I'd triggered it on a push.

→ "Generate LinkedIn Post" had failed on every merged PR since PR 49. My main branch only accepts pull requests, and the workflow was pushing straight to it.

Both fixes were small. Learning now starts when a PR adding to linkedin-finals is merged, and drafts arrive as their own PR.

The part that bothered me: nothing told me. A failed workflow is just a red X on a page I don't visit.

While I was in there, I also moved all 11 of my slash commands into skills, so Claude can pick the right one from its description instead of me remembering the name.

If your automation only runs when you're not looking, how would you know it stopped?

---

**Suggested hashtags:** #ClaudeCode #GitHubActions
**Suggested posting time:** morning CT

---

## Capture Your Final

After you edit and publish, save the published text as `linkedin-finals/2026-12-08-blog-post-drafts-and-broken-workflows.md` and merge it to main in a PR. The "Learn LinkedIn Style" workflow learns from it automatically.
