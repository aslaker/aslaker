---
name: linkedin-post
description: Generate a LinkedIn post draft based on recent PR changes
---

# LinkedIn Post Generator

Generate a professional LinkedIn post about recent changes to the portfolio site.

## Style Foundation

This skill applies the voice and style from the writing-style skill adapted for LinkedIn's shorter format. `VOICE.md` holds the rules for how Adam actually writes and wins wherever it disagrees with anything below. Key points:

- **Voice**: Calm, firm, blunt, funny. Strong opinions, weakly held.
- **Humor**: 1-2 light jokes or asides (scaled down from long-form's 2-5)
- **Boundaries**: No calling out individuals, no dunking, say what you'd say in person
- **Deliverable**: Even short posts should give readers something concrete

## Variables

PR_NUMBER = $ARGUMENTS
PR_TITLE = $ARGUMENTS

## Process

1. **Load voice and style** - Read `.claude/skills/writing-style/VOICE.md` first (it takes priority), then `SKILL.md` and `SAMPLES.md` for structure and concrete examples. Posts under "Published Posts" in `SAMPLES.md` are Adam's own writing, so weight them above the other samples
2. **Load learned preferences** - If `.claude/skills/writing-style/LEARNED.md` exists, read it and apply high-confidence patterns
3. **Gather context** - Read the most recent merged PR or current git diff to understand what changed
4. **Identify the story** - What problem does this solve? What's interesting about the implementation?
5. **Draft the post** - Write a LinkedIn-appropriate post following the voice rules, the guidelines AND learned preferences, then run the self-check at the end of `VOICE.md` and fix anything it catches
6. **Save the draft** - Write to BOTH locations:
   - `linkedin-drafts/YYYY-MM-DD-<slug>.md` (the public draft)
   - `.claude/skills/writing-style/feedback/YYYY-MM-DD-<slug>/draft.md` (for feedback tracking)
7. **Output capture instructions** - Tell the user the draft ID and how to capture their final

## Post Guidelines

### Structure (150-300 words)
1. **Hook** (1-2 sentences) - Blunt opener or question that stops the scroll
2. **Context** (1-2 sentences) - What did you build/change?
3. **The interesting part** (2-4 sentences) - Why does it matter? What did you learn?
4. **Call to action** (1 sentence) - Ask a question or invite engagement

### What to emphasize
- The "why" behind technical decisions
- Interesting challenges and how you solved them
- Learnings that others might find valuable
- Connection to broader industry trends

### What to avoid
- Pure feature announcements without insight
- Overly technical jargon without explanation
- Self-congratulatory language
- Generic statements like "excited to announce"
- Em dashes (use commas or periods instead)
- Vague claims without concrete examples

## Draft File Format

```markdown
# LinkedIn Post Draft

**PR:** #[PR_NUMBER] - [PR_TITLE]
**Generated:** [YYYY-MM-DD]
**Draft ID:** [YYYY-MM-DD-<slug>]

---

[Your draft post content here]

---

**Suggested hashtags:** #[relevant] #[hashtags]
**Suggested posting time:** [morning/afternoon] [timezone]

---

## Capture Your Final

After you edit and publish, save the published text as `linkedin-finals/[DRAFT_ID].md` and commit it to main. The "Learn LinkedIn Style" workflow learns from it automatically.
```

## Example Posts

### Good Example
```
Ever notice how most portfolio sites show projects as either "done" or "not done"?

I just added a 6-phase lifecycle indicator to my portfolio that shows where each project actually is: Concept → Design → Architecture → Building → Deployed → Iterating.

The interesting part: it forced me to be honest about where things really stand. My ISS tracker? Deployed. That AI tool I keep talking about? Still in architecture phase.

Building in public means showing the messy middle, not just the polished end result.

What signals do you look for when evaluating someone's side projects?
```

### Bad Example (don't do this)
```
Excited to announce I've added a new feature to my portfolio!

I implemented a project phase system using React and TypeScript. It shows different phases like concept, design, building etc.

Check it out at mysite.com!

#WebDevelopment #React #TypeScript #Coding #Developer
```

## After Generating

1. Review the draft for tone and authenticity
2. Adjust any parts that feel forced or generic
3. Add or remove hashtags as appropriate
4. Consider the best time to post for your audience

## Feedback Loop

This command is part of a feedback loop system that learns from your edits over time.

**After publishing**, save the published text as `linkedin-finals/<draft-id>.md` and commit it to main. The "Learn LinkedIn Style" workflow compares it to the draft and updates `LEARNED.md`.

You can still do it by hand with `/capture-linkedin-final <draft-id>` and `/synthesize-linkedin-feedback`.

See `.claude/skills/writing-style/README.md` for full documentation on how the feedback loop works.
