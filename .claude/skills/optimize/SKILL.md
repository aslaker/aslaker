---
name: optimize
description: Run the full site optimization pipeline for adamslaker.dev - accessibility audit, SEO audit, remediation planning and implementation - ending in verified commits. Use only when Adam asks to optimize the site end to end or runs scripts/run-optimize.sh; for a review without code changes, use accessibility-audit or seo-audit on their own.
disable-model-invocation: true
---

# Optimize the Site

Run the audits, plan the fixes and implement them, in this order. Each stage is its own skill, so follow it rather than repeating its steps here.

1. **Accessibility audit.** Follow `.claude/skills/accessibility-audit/SKILL.md`.
2. **SEO audit.** Follow `.claude/skills/seo-audit/SKILL.md`. It doesn't depend on step 1, so the two can run as parallel subagents.
3. **Check the plan.** Launch the `audit-remediation-planner` agent to review the new specs across both domains: add dependencies between accessibility and SEO specs that touch the same files, merge duplicates, and fix `parallel_safe` flags. Without that agent, do the same review yourself.
4. **Implement.** Launch the `audit-implementation-specialist` agent to follow `.claude/skills/implement-specs/SKILL.md`, or follow it yourself without that agent.
5. **Report** the audit totals by priority, specs completed and failed, and the commits made.

All output lives under `docs/accessibility/` and `docs/seo/`: `audits/` for reports, and `specs/{pending,in-progress,completed}/` for specs. `scripts/run-optimize.sh` runs this skill in a separate git worktree and branch so the changes can be reviewed before merging.
