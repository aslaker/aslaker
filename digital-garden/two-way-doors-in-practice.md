---
stage: seed
planted: 2026-12-10
tended: 2026-12-21
title:
point:
audience:
post:
---

## Seed

Auto-merge whatever is low risk and easy to roll back, and decide what counts as "low risk" by asking who gets hurt and whether the door swings both ways.

## Notes

From a voice brainstorm on Dec 10, 2026. Quotes are Adam's words, lightly cleaned up from speech-to-text. Not a draft yet.

### Builds on

- [The patterns didn't change. The speed did.](../blog-drafts/the-patterns-didnt-change-the-speed-did.md): introduced one-way and two-way doors, and shipping as many low and medium risk changes automatically as possible. This post would be that idea in practice.
- Attention is the currency now (`blog-drafts/attention-is-the-currency-now.md`, on draft PR 69 when this was planted): one-way doors are what earn an interruption. This post is about how the rest gets out of the way.

### Related

- [Teaching an agent my voice](teaching-an-agent-my-voice.md): tunes voice rules from his edits the way this one tunes the classifier's rules from real PRs.
- [How much to understand what agents build](how-much-to-understand-what-agents-build.md): asked where this classifier draws the line between medium and high, he couldn't say, because agents built it.

### Start with my personal site

- adamslaker.dev auto-merges everything. "On my personal site, I didn't care because it's my personal site, right? It's easy for me to undo it."
- The kernel: "you should be auto merging on things that are much lower risk and easier to roll back."
- "Why wouldn't I auto merge on a site that's my personal site? And the only person damaged is me. So the risk taken on is mine."
- "Versus if I set up auto merge on a site that's for clients or paying clients, that's a very different risk profile. And you need to consider that separately." Sites with heavy traffic, or that are used or paid for, are a different conversation.

### How Tasterra sorts risk

- Tasterra uses low, medium and high risk, not one-way and two-way doors yet ("though I may move to that verbiage").
- The goal: "we're trying to move up the scale of those classifiers to be able to auto merge as much as possible."
- **Low:** bug fixes, small UI tweaks. "Anything that's a two-way door, I'd consider very firmly in the low risk area."
- **Medium:** still two-way doors, but more impact on the user's day to day, like small enhancements. "Actual impact on day to day. But not a one-way door at all."
- **High:** either two-way doors that make big shifts and could cause real downtime (but are still easy to roll back), or one-way doors.
- The main one-way door is the data model: "my user already started using this. Now we're kind of stuck because we've collected data and maybe we don't need that data anymore. Maybe we need to shift the data. Maybe we need to change the data model." Fixing it means a migration, especially once users have data in it.

### Other one-way doors

- Big UI shifts that make users relearn the app: "moving back from that becomes really difficult because we're like, 'Hey, I got used to this new system.'" Technically easy to revert, but rolling back costs users all over again.
- "How authentication works too, that can be a big one-way door."

### Where the fewest one-way doors live (a wager)

- "I would wager, I could be wrong, and I would love for other people to argue against me, but the API side, like backend logic, probably has the fewest one-way doors, minus some really important business logic." Because "it is not directly in front of the user all the time, and it's easy to change how business logic works while keeping the rest of the application running."
- Refined after pushback (an API contract other people build against is a classic one-way door): "maybe that's the distinction, right? Public versus private."
- Internal interfaces are easy to change, "especially if it's an interface that's obfuscated behind, say, a BFF pattern, or that's actually in a BFF pattern."
- "If it's public facing or has a higher usage externally, more than one application, then versioning becomes really important."
- Possible angle (Claude's framing in the conversation, not Adam's words): the more consumers an interface has, the more one-way it gets, and versioning turns a one-way door back into a two-way one, since the old version keeps working while people move over.

### The classifier is a static GitHub Action, not an agent

- "It's actually a static classified GitHub action."
- Why that matters: "if it is wrong, it means the rules are wrong." He'll see a PR and say "wait a second, this doesn't make sense as low or medium or high," and "the question is not 'did the agent judge it wrong?'" Instead: "how do we change the rules so that this isn't low, medium, or high?"
- "This is also why I like it to be deterministic."

### Loosening the rules over time

- "Mostly I've changed the rules so that it becomes looser. Actually, it was too strict at first. And what I realized was I actually wanted to auto merge more stuff than the original classifier allowed. Which is kind of the direction that I wanted to head in."
- What gave him the confidence: "a little bit of both," meaning a track record of PRs he'd have waved through anyway, and better safety nets.
- Example: small UI enhancements now auto-merge "because now I have a verify step that actually posts screenshot proof to show what was changed. So I don't actually need to spin it up and look at it anymore."
- He still glances at the screenshots for content changes and "pretty much any significant changes to the UI." Small updates and color changes: "I'm fine with auto merging."
- Possible angle (Claude's framing, which he didn't push back on): you widen auto-merge by making trust cheaper to earn, with evidence like screenshots, not by caring less.

### How others tier agent PRs (research, Dec 21, 2026)

Gathered by Claude from public write-ups after a voice call. These are research notes, not Adam's opinions.

- **Vercel:** an LLM classifier labels each PR high or low risk, and low risk is approved with no human. 58% of PRs in their largest monorepo now merge without human review, with zero reverts across 671 auto-approved PRs. Auth, payments, data and infrastructure changes are always high, and so is any PR over 100 files. Paths with code owners always need a human, and the classifier fails open to human review. ([Vercel](https://vercel.com/blog/58-percent-of-prs-in-our-largest-monorepo-merge-without-human-review))
- **Path rules as the floor:** a common pattern is that fixed path rules set the minimum tier, an AI reviewer may raise a tier but never lower it, the author (human or agent) never grades its own work, and the agent can't edit the rules that grade it. ([AI Pattern Book](https://aipatternbook.com/risk-based-review))
- **Cognition's Devin Bots** auto-merge low-risk work. The critique: most teams never wrote down what low risk means. ([devdot](https://www.devdot.co/blog/devin-bots-auto-merge-low-risk-changes-define-low-risk-in-code))
- **Reversibility is scored apart from size.** A tiny feature flag default change can be a one-way door, and a huge docs change can be a two-way door.
- **The catch**, which Adam asked to keep in: nearly all of this evidence comes from the companies that built or sell these systems. There are no independent studies behind it yet. He called it "something worth considering."

### Open questions

- What exactly does the Tasterra classifier check (file paths, migrations, auth code, diff size)? Adam will find out.
- Has it ever labeled something wrong? His answer: it "hasn't gotten anything wrong because it is static," so any wrong label is a rules problem. A real example of a rule he changed would help the post.
- Will Tasterra switch from low/medium/high to one-way and two-way door wording?
- How does this change for client sites and paid apps? He flagged it as needing separate thought.
