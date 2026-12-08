---
title: "The patterns didn't change. The speed did."
created: 2026-12-08
source: Claude Duet first draft, written from a voice interview with Adam
---

# The patterns didn't change. The speed did.

I haven't written a line of code since July 2025.

That's almost a year and a half. For someone who genuinely liked coding, that's a big shift. And I'm shipping more than I ever have.

I wanted to get down on paper where I think we are with AI, what's actually changed for engineers, and what I think you still need to know. Partly for myself. Partly because I keep running into the same worries from engineers at every level.

A small confession first: I'm not writing this alone. I've been working out this post by talking it through with Claude Duet, while it orchestrates a few of my other projects in the background. Which is kind of the point.

## Where we are

Quick recap of the last few years.

We started with standard inference: send a prompt, get a response. Then came the wrappers, products built around a model call. Then agents, and with them Claude Code, Codex and Cursor.

Now we're on the edge of what I've been calling the bot era.

Agents still need a lot of hands-on orchestration. You set them up, point them at the work and steer them. Bots take a lot of that orchestration away. They start to function more like a digital coworker.

You can see the pattern showing up all over the place. Grok Bot. Orca. Claude Duet, the one I'm talking to right now. Other companies are building their own.

Each step builds on the last one. It's all one evolutionary trend.

## What most people get wrong

Most people think we're dealing with a pile of brand new stuff that we have to rebuild our lives around.

I don't think we are.

The patterns have been here all along, especially when I look at it from the engineering side. Handing off work, reviewing it, deciding what's safe to ship, communicating clearly with whoever is doing the work. We've been handling all of that for a long time.

The concepts aren't new. They're accelerated.

There's more we can automate than ever before. But the principles behind it are ones we've been working with the whole time.

## What changed in my day-to-day

Two big things.

### 1. I work one level of abstraction up

A lot more of my day is managing agents. That looks a lot more like leading a team than writing code.

Communication and leadership skills were always valuable. Now they're the core value. If you can explain clearly what you want, break the work down and review what comes back, you're in good shape.

### 2. My mindset about shipping changed

As more of what we build heads to production, the goal shifts. I'm looking for more things that can ship faster, with more automation.

So I look for the low and medium risk changes and ship as many of them automatically as I can. That means accepting some amount of risk. The key is keeping the surface area of that risk responsible, so quality holds up. And when something does need fixing, the follow-up is just as fast as the change was.

The best way I've seen this put is one-way doors and two-way doors.

A two-way door is a decision you can walk back. Those are fine to merge through. A one-way door is hard or impossible to undo. Those are the ones I want to be looking at.

### The new currency is attention

This is the biggest thing I've run into recently.

My attention is the limiting factor.

So the question becomes: how do I build systems that bring the high value items to my attention, and automate everything else?

## What engineers still need to know

If you're not writing the code, what's left? A lot, actually.

- **Systems.** How the pieces fit together.
- **Architecture.** The structural calls are still yours to make.
- **Data modeling.** Good data modeling still matters.
- **Patterns.** You need to be able to call out a specific pattern for a specific use case.
- **The domain.** More than anything else.

That last one is the big one. If you don't know the domain you're building against, you won't know which patterns to apply to the problem at hand. Everything else on this list depends on it.

## What you can stop spending so much time on

You don't need to learn the ins and outs of syntax or a specific language anymore.

Learn the higher level picture instead: what different languages are good for, and which use cases fit which. Getting deep into the best practices of one language is useful for optimization. But that's down the line. It's not the high value work up front.

To be clear: I don't think people should stop learning how to code. It's still really useful to know. Just don't make it your primary effort.

Learn architecture. Learn patterns. Learn systems thinking.

And spend a lot of time in discovery. Product engineering is more important now than ever. You should be able to sit down with product folks and help them figure out what they're actually trying to build. Being able to hold your own in those meetings helps quite a bit.

## Who I hope this helps

I wrote this mostly for me. But I hope it's useful if you're:

- A junior or mid-level engineer worried about your job
- A senior or principal engineer who hasn't taken big steps into AI yet
- Already on the AI side and wondering if you learned the right things
- Outside engineering and curious how this is changing from the inside

If you're in that first group, here's the good news: most of what matters now can be learned today, and very little of it is syntax.

What's one thing you've stopped doing since agents showed up, and what's one thing you're doing more of?
