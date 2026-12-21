---
stage: seed
planted: 2026-12-21
tended: 2026-12-21
title:
point:
audience:
post:
---

## Seed

Agents hoard: they say every comment and doc is worth keeping, so stale context piles up in a repo and quietly steers the next agent wrong.

## Notes

From a voice call on Dec 21, 2026. Quotes are Adam's words, lightly cleaned up from speech-to-text. Not a draft yet.

### Maybe the first of a series

- A possible series on agent failure patterns that look a lot like human ones, "not all that different than what we see in human beings." He first called it "agentic psychosis" ("for lack of a better term"), then dropped that term (see below).
- "We're seeing some of these patterns of hoarding."
- A second pattern he named: "being confidently wrong about something when it doesn't have all the context."
- "Let's outline some of these things maybe individually even. Like, I think agent hoarding is a great one."
- He framed it as something to help the model get better at, not a dig: "this is just like something that's part of the model, right? And I want to help you get better at this."

### Possible titles and framing

- Lead title family: **blind spots**, the plainer, less technical one. "Blind spots is good. Yep, that's great."
- Candidates from the conversation (Claude's suggestions): "Your agent has blind spots", "Your agent's blind spots are your blind spots", "Same blind spots, faster" (ties back to his first post), and "Your agent inherited your biases", which he said "I do like that" to.
- Alternative: **"Your agent has cognitive biases."** He said "I think we're getting closer." Hoarding maps to status quo bias, and confidently wrong maps to overconfidence bias (the mapping was Claude's suggestion).
- What he wants from the hook: eye-catching but accurate.
- "Agents are not always right... they seem magical when it first happens... we really do have to continue to critically think about it."
- "How can I find something that highlights agents as just as wrong as we can be? While still being incredibly effective and very useful tools."
- The tie to his first post: these patterns have existed for years. "How can we leverage solutions for these patterns... within the agentic space? That way, people don't think, 'Oh my gosh, all this agent stuff is brand new.' It's not. We have the answers for this or many of these things already."
- Candidates he passed on: "psychosis" (eye-catching, but flippant and not inclusive), "superstitions" (misleading), "bad habits" (doesn't strike him).
- He wants to keep exploring this angle.

### Built-in biases vs. layered-on biases

- He wants to split "the baked in agent biases that actually come from the training data and the company that built them" from "the additional biases that can be factored in from the user."
- Built in: "The agent was built with this training data, with these biases built in. Can't get away from them."
- Layered on: "in the context and memory and the different things that it does with the user... those are additional biases that get layered on."
- His metaphor, with his own hedge: "it's not the best one, but it's almost a nature versus nurture, right?"

### Where it came from: repo discipline

- He's been working on repo cleanliness, "repo discipline". He said "a lot of this comes from Lauren Townsend, I think" (the name may be misheard from speech-to-text).
- He first built a verification skill, which "does a fair amount of work for me in one of my repos."
- The next question: "how can we find all the areas where we can get sort of secret context staleness and pollution? And one of those is comments."

### Comments

- When he wrote code himself, comments told the next person what was going on, or "we did it this way because of this... we should probably come up with a better workaround", with a TODO or FIXME, expecting the next person to fix it when they had time.
- With agents: "agents will leave comments, and those comments typically justify either a shortcut or a less comprehensive way of doing something... that comment now becomes a semi-permanent workaround."
- Some comments were relevant when written and are outdated now.

### The hoarding

- "When I went in to ask my agents about whether or not the comments were useful, they say yes. And I found that to be true of documentation as well... they overfit on the documentation that should be kept. And they find it really difficult to find things that shouldn't be kept."
- He prunes docs mostly by hand now, asking "is it still relevant in the context of the application?" That catches stale sections and leftovers from tools he no longer uses, but not everything.

### Ideas from the conversation (Claude's suggestions, which he liked; not his findings)

- Flip the question: the agent has to prove a comment or doc is still true against the code, or it goes.
- A comment that justifies a shortcut is a hidden to-do: make it a ticket or delete it.
- Work backwards from behavior: every time an agent does something dumb, ask which doc or comment led it there. That finds docs that are still true-ish but steer it wrong, like a pattern doc for something he's outgrown.
- Ask the agent where its claim came from: "you said this thing, tell me where in the context you found it." (Also a check on the confidently-wrong pattern.)

### Related

- [Guiding idea: old idea first, then what's new](_guiding-idea.md): this series is a clean case of it.

- [How much to understand what agents build](how-much-to-understand-what-agents-build.md): the other side of the same problem. There, what the agent built is a black box to him; here, what the agent left behind outlives its reasons.

### Open questions

- What other agent failure patterns mirror human ones, and does each get its own seed?
- What does the verification skill check today, and could it catch stale comments?
- Which of the ideas above has he tried, and what did it find?
