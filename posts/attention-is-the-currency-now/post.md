---
title: "Attention is the currency now"
description: "Attention and time are two things that are intrinsically linked. You cant get more of either one than you already have, and they are both dependent on each other. Paying attention to something is ultimately spending time on it. In both cases you are “paying” and “spending” from a fixed bucket."
stage: ready
publishedAt: "2026-12-10T22:54:54.994Z"
updatedAt: "2026-12-10T22:54:54.994Z"
tags: []
---

Attention and time are two things that are intrinsically linked.  You cant get more of either one than you already have, and they are both dependent on each other. Paying attention to something is ultimately spending time on it.

In both cases you are “paying” and “spending” from a fixed bucket.

In my last post I said the new currency is attention. In this post I want to dig into that, because man does it continue to resonate with me.

How do you split your attention across a bunch of agent threads? And how do you build those agents so they know what's actually worth your attention?

## How I spend it today

The tool I mainly use right now is Orca. It lists all my threads down the left side, grouped by project. I pin the main ones at the top, and I set up the view so I can see at a glance which ones are running.

I try to keep it to three to five threads at a time.

I want to push for more. It's just hard to manage.

That's where bots come in. They add a second layer of delegation. The bots manage the threads, and I manage the bots. So I'm working one abstraction up again, which is the same direction I talked about last time.

But that only works if what comes back up to me is worth reading.

## Where it goes wrong

This is the biggest issue for me.

Agents regularly get it wrong when they build product and project briefs, tell me what was actually done, or help me review PRs. They give me way too much information. Or they make up a bunch of abbreviations that I've never seen and have to decode.

It overloads my brain.

I've spent real time digging through super verbose documents to find the few things that were actually useful. The agent saved me time on the work. Then I spent it back on the report.

What I need is simple:

- The answer, in plain words
- The things that are high value
- The things that would actually be a problem in a PR

I don't need to look at every single thing.

## Delegation is about the loop

Clear instructions let an agent run longer on its own. That part isn't surprising.

The part people miss is that good instructions tell the agent two things. What you want done, and which parts of it need you in the loop.

Without that second part, agents come back with "Hey, I'm ready for you," or a document full of things you don't need.

And to be clear: you can't always define that up front. Sometimes it takes a few iterations to figure out how to communicate it.

## Where it goes right

The best example I have is from using the BMAD method.

We started with brainstorming. Then we wrote a PRFAQ, a press release plus frequently asked questions. It's Amazon's way of working backwards from the announcement, so you can figure out what you're actually building. Then we went through some early grounding.

Later, when we started building out UX prototypes, the agent grounded itself firmly in that PRFAQ.

Every time it raised something or made a call, it linked back to specific evidence. Something like: "Remember, in the PRFAQ we said this."

At that point I could look at it and say "yep, that's correct." Or "I think we got that a little wrong," and we'd change it.

Zooming out, the times it got it most right were when it raised something that was:

- **A one-way door.** A decision that's hard or impossible to undo.
- **A two-way door that really mattered.** Something reversible, but important enough to look at.

The flags that worked looked like "You decided on this. Are you still sure?" or "This is linked to this other thing."

Two things made those flags worth my attention. They pointed at evidence I could check, and they only showed up when the stakes were real.

## How agents learn what's worth interrupting you for

This is something you work out together with the agent. It's about putting in the reps and iterating.

Read through the documents and outputs the agent generates. Find what's useful and what isn't. Do some research on how attention actually works. Then apply what you learn back to the agent.

When you're first building a system, read more of the output than you normally would. But right away, ask yourself two questions:

1. Is any of this actually giving me value?
2. Is it giving me that value in the most efficient way possible?

If I have to read six paragraphs and sit there figuring out what the agent is really saying, that's not valuable. If the agent can give me the same value in three sentences, that's an improvement to the system.

## Don't treat it as canon

Whether you're using Claude, ChatGPT, Gemini or whatever your agent of choice is, don't take what it gives back as canon.

They're prediction machines. Very good ones, but prediction machines. (If one of them ever convinces me it's conscious, we'll have a very different conversation. We're not there.)

Because they can look like magic, it's easy to fall into a bad habit. We start treating everything they say as the right answer. And we start treating ourselves, the human layer, as the ones who must be missing something.

"Claude said this, so maybe I just don't understand it."

Don't take it at the agent's word.

Know your own limits as a human being. You can move your attention around a little, but it's baked into our biology, and there's a limit to that well. Build your systems knowing that limit is there. You shouldn't have to read every output, and you shouldn't have to read every bit of the ones you do.

## A quick check for any agent output

Here's a quick check, pulled from all of the above, for when you're tuning how an agent reports back to you:

- **Does it tell me something I need to act on or decide?** If not, it doesn't need to reach me.
- **Could it say the same thing in fewer words?** Six paragraphs that could be three sentences is a fix waiting to happen.
- **Does it point to evidence I can check?** "Remember, in the PRFAQ we said..." beats a confident claim with nothing behind it.
- **Is it a one-way door, or a two-way door that really matters?** Those earn an interruption. Most things don't.
- **Did it invent a term I have to decode?** Plain words, every time.

## Same patterns, again

This brings it back to my first post. None of this is new.

These patterns have been around forever. It's effective communication. When you tune how an agent reports back to you, you're teaching it effective communication.

And effective communication, by default, respects the fact that the person on the other end has limited attention.

What's one thing an agent hands you that you've stopped reading, and what would you want it to say instead?
