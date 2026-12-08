---
name: synthesize-linkedin-feedback
description: Rebuild LEARNED.md, Adam's learned writing preferences, from every draft/final analysis in .claude/skills/writing-style/feedback/. Use after capturing one or more published LinkedIn posts, when Adam asks what Claude has learned about his writing, or when the learned preferences look stale. learn-linkedin-finals also follows this skill for its unattended runs.
---

# Synthesize LinkedIn Feedback

Fold every `feedback/*/analysis.md` into `.claude/skills/writing-style/LEARNED.md`, which `linkedin-post` and `linkedin-blog-post` apply to future drafts.

## Process

1. **Gather** every `.claude/skills/writing-style/feedback/*/analysis.md` and its "Extracted Preferences".
2. **Count** how many analyses show each preference. Treat preferences that say the same thing in different words as one.
3. **Classify:**
   - **High-confidence:** seen 3 or more times. Auto-applied to drafts.
   - **Emerging:** seen once or twice. Noted, not enforced.
   - **Anti-patterns:** things he consistently edits away from.
4. **Handle conflicts.** When two preferences contradict ("shorter" against "more detail"), keep both as emerging until more pairs settle it, since the preference may depend on the kind of post.
5. **Ask about emerging patterns** in an interactive session: list them and ask which to promote to high-confidence. In an unattended run, don't ask; leave them under "Emerging Patterns", where Adam can promote one by moving the line.
6. **Write `LEARNED.md`** in the format in `references/learned-format.md`. Update it rather than starting over: keep existing high-confidence patterns, refresh counts, add patterns that crossed the threshold, and keep every line Adam added or moved by hand.
7. **Report** in the short shape at the end of `references/learned-format.md`.

## Too little to go on

- **No analyses yet:** change nothing and say so. The loop starts with a draft from `linkedin-post`, which he edits and publishes, then a final saved in `linkedin-finals/` or captured with `capture-linkedin-final`.
- **One analysis:** record its preferences as emerging, and say that three or more pairs make the patterns reliable.

The repo is public, so write preferences as general habits, with no names or private details.
