---
title: "The patterns didn't change. The speed did."
description: |-
  I haven't written a line of code since July 2025.
  That's almost a year and a half. For someone who genuinely liked coding, that's a big shift. And I'm shipping more than I ever have.
  I wanted to get down on paper where I think we are with AI, what's actually changed for engineers, and what I think you still need to know. Partly for myself. Partly because I keep running into the same worries from engineers at every level.
  A small confession first: I'm not writing this alone. I've been working out this post by talking it through with Claude Duet, while it orchestrates a few of my other projects in the background. Which is kind of the point.
stage: published
publishedAt: "2026-12-08T19:59:39.280Z"
updatedAt: "2026-12-08T20:36:04.814Z"
tags: []
hero: 01M9BNX7E9RC6TZN2MPDF4NRFY.01M9BNX9CAYRF51FHEWD2D1Q2C.png
heroAlt: ""
---

I haven't written a line of code since July 2025.



That's almost a year nd a half…



For someone who genuinely likes (or should I say liked) coding, that's a big shift.



The odd part of course is, I'm shipping more than I ever have.



I wanted to finally get written down where I think we are with AI, what's actually changed for engineers, and what I think you still need to know. 

\
This is mostly for myself, but in a big it is also in a part because I keep running into the same worries from other engineers at every level.



A small confession first: I'm not writing this alone. I've been working out this post by talking it through with Claude Duet, while it orchestrates a few of my other projects in the background. This is the new normal, which is kind of the point.

## Where we are

A quick recap of the last few years.

We started with standard inference: send a prompt, get a response. Then came the wrappers, products built around a model call. Then agents, and with them Claude Code, Codex and Cursor.

Now we're on the edge of what is quickly being calling the bot era.

Agents still need a lot of hands-on orchestration. You set them up, point them at the work and steer them. \
\
Bots have now taken a lot of that orchestration away. They start to function more like a digital coworker.\
\
At the end of the day they are one in the same, but each new abstraction has a bit more tooling, guidance, and orchestration added in.



You can see the pattern showing up all over the place. Grok Bot. Orca. OpenAI Dots. Claude Duet, the one I'm talking to right now. Other companies are building their own.

Each step builds on the last one. It's all one evolutionary trend on a sliding scale.

## What most people get wrong

Most people think we're dealing with a pile of brand new stuff that we have to rebuild our lives around.

I disagree.



The patterns have been here all along, especially when I look at it from the engineering side. 

Handing off work, reviewing it, deciding what's safe to ship, communicating clearly with whoever is doing the work. We've been handling all of that for a long time.



The concepts aren't new. They're accelerated.



There's more we can automate than ever before. But the principles behind it are ones we've been working with the whole time.



When you get to the end of a project and you realize you haven’t built what the original stakeholders wanted, that’s a discovery problem.  Not an AI problem.  We are just getting through these cycles faster than before, and the communication and orchestration problems that were already there are being highlighted in a way they never have been before.

## What changed in my day-to-day

Two big things.

### 1\. I work one level of abstraction up

A lot more of my day is managing agents. That looks a lot more like leading a team than writing code.

Communication and leadership skills were always valuable. Now they're the core value. If you can explain clearly what you want, break the work down and review what comes back, you're in good shape.

### 2\. My mindset about shipping changed

As more of what we build heads to production, the goal shifts. I'm looking for more things that can ship faster, with more automation.

So I look for the low and medium risk changes and ship as many of them automatically as I can. That means accepting some amount of risk. The key is keeping the surface area of that risk responsible, so quality holds up. When something does need fixing, the follow-up is just as fast as the change was.



Observability layers become crucial to creating self healing systems here.  Automated and rehearsed rollbacks equally so.



The best mental model I've heard for which PRs should be automatic vs. which shouldn’t are one-way doors and two-way doors.



A two-way door is a decision you can walk back. Those are fine to merge through. A one-way door is hard or impossible to undo. Those are the ones I want to be looking at.

### The new currency is attention

This is the biggest thing I've run into recently.

Our attention is the limiting factor and the bottleneck that can’t be overcome (that is until we interface with computers somehow at a physical level 😳.

So the the new question becomes: how do I build systems that bring the high value items to my attention, and automate everything else?

## What engineers still need to know

If you're not writing the code, what's left? A lot, actually.

- **Systems.** How the pieces fit together.
- **Architecture.** The structural calls are still yours to make.
- **Data modeling.** Good data modeling still matters.  Bad data in still equals bad data out.
- **Patterns.** You need to be able to call out a specific pattern for a specific use case.
- **The domain.** More than anything else.

That last one is the big one. If you don't know the domain you're building against, you won't know which patterns to apply to the problem at hand. Everything else on this list depends on it.

## What you should stop spending so much time on

You don't need to learn the ins and outs of syntax or a specific language anymore.

Learn the higher level picture instead: what different languages are good for, and which use cases fit which. Getting deep into the best practices of one language is useful for optimization. But that's down the line. It's not the high value work up front.

To be clear: I don't think people should stop learning how to code. In fact, I think it’s still a really important practice to develop your critical thinking skills. It just doesn’t need to be your primary effort anymore.

Learn architecture. Learn patterns. Learn systems thinking.



Spend a lot of time in discovery. Product engineering is more important now than ever. You should be able to sit down with product folks and help them figure out what they're actually trying to build. Being able to hold your own in those meetings helps quite a bit.

## Who I hope this helps

I wrote this mostly for me. But I hope it's useful if you're:

- A junior or mid-level engineer worried about your job
- A senior or principal engineer who hasn't taken big steps into AI yet
- Already on the AI side and wondering if you learned the right things
- Outside engineering and curious how this is changing from the inside

If you're in that first group, here's the good news: most of what matters now can be learned today, and very little of it is syntax.

\
Go spend more time in discovery calls.  Go spend more time learning soft skills.  If you can write down the steps of your job, then you will eventually be replaced.  



Exist in the nebulous spaces.
