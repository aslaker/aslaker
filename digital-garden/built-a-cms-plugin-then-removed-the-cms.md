---
stage: seed
planted: 2026-12-27
tended: 2026-12-27
title:
point:
audience:
post:
---

## Seed

I put EmDash on my own site to learn it for client work, built a Writing Studio plugin for it, and the experiment's real result was that a one-person, build-in-public site doesn't need a CMS at all.

## Notes

From a brainstorm on Dec 26, 2026, about editing this site's production content from the laptop. Not a draft yet.

### Working title

I built a CMS plugin, then removed the CMS

### The story so far

- adamslaker.dev was the low-risk testbed: learn EmDash and its plugin ecosystem here, then use it on LocalTech Labs client sites that actually need a CMS.
- He built the Writing Studio as a native EmDash plugin. It runs only under `astro dev`, on the laptop.
- Then the friction: editing production from the laptop. Passkeys are tied to the domain, and the admin only talks to its own server. Every fix he tried (a dev-against-production mode, a proxy, live-editing production from the studio) felt wrong.
- The root cause showed up late: the studio's agents run on his local Claude Code subscription, so writing has to happen on the laptop. Reaching into production was always going to fight that.
- The verdict: EmDash is proven to him as a CMS. It's a bad fit for his own site, because he can deploy so fast that he doesn't need one.
- Where it's going: posts become folders in the repo, every save is a commit, and each commit is labeled agent or human. Publishing is merging a PR.

### Why it matters to readers

- The experiment worked, just not the way he planned. Learning a tool well enough to say "not here" is a result too.
- The question to ask before adding a CMS: who edits, from where, and on whose machine? For a client editing from a phone, a CMS fits. For one developer who ships on merge, git already is the CMS.

### Angles

- Old idea: "use the right tool for the job" and "git is a database." New: agents running on a local subscription quietly decide where the work has to happen.
- The constraint he didn't see: he kept trying to make production reachable from the laptop when the real need was for the writing to live on the laptop.
- What git gives for free: revision history is the commit log, drafts can be public in the repo on purpose, and PRs are the review step.
- Labeled commits as learning data: when a human commit follows an agent commit, that's exactly what the agents should learn from about his writing.
- Building in public gets easier: anyone can see a post's whole life, from seed to draft to published, in the repo.
- The CMS still has a job, just a different one: client sites where the client keeps their own content.

### Possible deliverable

- A short "do you need a CMS?" decision check: who writes, where they write, how fast you can deploy, and whether the content history should be public.

### Related

- [Guiding idea: old idea first, then what's new](_guiding-idea.md)
- [Static today, editable tomorrow](static-today-editable-tomorrow.md): the client-site side, where a CMS is still the right call.
- [Teaching an agent my voice](teaching-an-agent-my-voice.md): the learning loop that the labeled commits feed.

### Open questions

- Write it now, or after the move off EmDash ships, so the post can show the new setup working?
- How much of the plugin build goes in: enough to show what he learned about EmDash, or is the removal the whole story?
- What did he give up by removing it (image uploads, tags, the rich editor), and how does each get replaced?
- Is the takeaway "CMSes are overkill for solo sites" or the narrower "check where your agents run before you pick an architecture"?
