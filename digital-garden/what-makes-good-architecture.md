---
stage: seed
planted: 2026-12-13
tended: 2026-12-14
title:
point:
audience:
post:
---

## Seed

"It's not about good architecture, it's about a good architect."

## Notes

From a voice call on Dec 13, 2026. Quotes are Adam's words, from speech-to-text. Not a draft yet.

The starting thought: "So the thought about architecture and what makes good architecture."

### The angle

"I think sometimes that's the wrong question or the wrong answer. I think when you think about architecture, the idea is you have a problem and you can solve it with the minimum solution possible. And technically, that is good architecture."

### Example: the cache

"And that could mean, hey, I'm going to need to cache some data on the back end, but I'm just going to cache it in memory because I don't know the load. And so that's good architecture because you've balanced the solution with the probabilities of what's going to come up."

### Comprehensive up front

"Sometimes I think people get confused with good architecture being comprehensive up front. And that's almost never the case."

### A good architect

"It's not about good architecture, it's about a good architect. It's really about being able to say, I've experienced this domain before. I can balance the likelihood that we'll need Redis as a cache versus an in-memory cache, and making that decision earlier. A better architect is really just based on experience, not necessarily how much they know. It's how much they've experienced."

### From UI architecture (Dec 14, 2026 call)

From a call on Dec 14, 2026. Quotes are Adam's words, from speech-to-text.

"I spent a lot of time in the user interface architecture world before I moved to more topological and like multi-system architecture... engineers would try and guess all of the possible things that a user might need or do with our application. And that can work at startups... because you do want to source this from your users. It definitely doesn't work at enterprise..."

"...especially in the React space, components that are abstracted too early... this will be a reusable component, and then it never gets reused or it gets reused one time. Or interfaces that are overly complex because they are trying to guess at the way people will use them..."

### DRY and AHA

"One of my favorite rules is DRY, don't repeat yourself... it's a really good rule... However, when people talk about that rule, they tend to forget... the AHA rule, which is avoid hasty abstractions... it's an antithesis to don't repeat yourself. So if you abstract too early, now you have another piece of software or another file to maintain. And no one actually ended up using it. You need to prove that it's useful before you can actually abstract it out into something that's reusable."

### Related

- [The patterns didn't change. The speed did.](../blog-drafts/the-patterns-didnt-change-the-speed-did.md) names architecture as one of the things still worth learning, and the domain as the one everything else depends on.
