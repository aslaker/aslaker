# LinkedIn Post Draft

**PR:** #54 - Learn from blog posts the way the LinkedIn loop does
**Generated:** 2026-12-08
**Draft ID:** 2026-12-08-blog-learning-loop

---

My AI drafts learn from my LinkedIn edits. My blog posts didn't. That bugged me.

So I gave the blog the same loop.

Here's how it works. Claude's first draft gets saved untouched. Every Monday at 6 AM Central, a workflow reads my published posts from the site and opens a PR that saves them next to the drafts. Merging that PR compares the two and opens a second PR that updates my voice rules.

Two PRs because pushing straight to main is blocked by a ruleset (good), and claude-code-action doesn't run on push events anyway. The review step turned out to be the feature. I see exactly what it thinks I changed before it learns anything.

The part I liked most: a new route serves any published post as Markdown at /blog/<slug>.md. Drafts return 404, same as the HTML page. No scraping, no copy and paste.

One catch. A pattern that holds on LinkedIn can be wrong for a blog post, so each learned rule now gets tagged "(blog)" or "(LinkedIn)". Short punchy paragraphs work on a feed. They read differently in a 1,200 word essay.

Both learners share a concurrency group, so they never rewrite the same file at once.

What's one thing you correct in AI output every single time?

---

**Suggested hashtags:** #BuildingInPublic #Astro
**Suggested posting time:** morning CT

---

## Capture Your Final

After you edit and publish, save the published text as `linkedin-finals/2026-12-08-blog-learning-loop.md` and merge it to main in a PR. The "Learn LinkedIn Style" workflow learns from it automatically.
