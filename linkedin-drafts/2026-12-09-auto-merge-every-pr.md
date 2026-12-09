# LinkedIn Post Draft

**PR:** #65 - Turn on auto-merge for every PR
**Generated:** 2026-12-09
**Draft ID:** 2026-12-09-auto-merge-every-pr

---

I was the slowest part of my own deploy pipeline.

Most of my PRs on this site are written by Claude. They open, the checks pass, and then they sit there until I click merge.

So I added a small workflow that turns on auto-merge for every PR into main. Once the required checks pass, it merges itself. Drafts and Dependabot PRs are skipped.

The part that tripped me up: the token. The default GITHUB_TOKEN would be the obvious choice. But a merge made with it doesn't trigger other workflows, so my Cloudflare deploy would never run. The PR would merge and the site would stay stale. I used a personal access token instead.

Then the honest part. Auto-merge on an earlier PR is on, both required checks passed, and the ruleset asks for no approvals. It still hasn't merged. Something outside what I can see is blocking it, so the workflow only pays off once I find that.

Lesson so far: automating the click is the easy half. Knowing why a merge is blocked is the real work.

What's something in your pipeline that waits on you for no good reason?

---

**Suggested hashtags:** #BuildInPublic #GitHubActions
**Suggested posting time:** morning CT

---

## Capture Your Final

After you edit and publish, save the published text as `linkedin-finals/2026-12-09-auto-merge-every-pr.md` and merge it to main in a PR. The "Learn LinkedIn Style" workflow learns from it automatically.
