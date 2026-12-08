# Remediation Spec Format

Shared by `accessibility-audit`, `seo-audit` and `implement-specs`. One file per issue, named `spec-NNN-short-description.md`, in `docs/<domain>/specs/pending/`. Numbers run per domain, starting after the highest existing number in `pending/`, `in-progress/` and `completed/`.

## Frontmatter

```yaml
---
id: spec-001
title: Fix color contrast on primary buttons
priority: 1              # 1 critical, 2 high, 3 medium, 4 low
domain: accessibility    # accessibility or seo
depends_on: []           # spec ids that must be done first
blocks: []               # spec ids waiting on this one
parallel_safe: true      # false if it touches files other specs also touch
files:
  - src/components/ui/Button.tsx
# accessibility only
wcag_criteria: ["1.4.3"]
# seo only
seo_category: meta       # meta, structure, content or technical
impact: high             # high, medium or low
effort: low              # high, medium or low
---
```

## Body

```markdown
## Problem
What's wrong, with file and line references.

## Reference
Accessibility: the WCAG success criterion, its level, the current state and the required state.
SEO: how it affects search visibility and users, and the expected improvement.

## Solution
Step-by-step changes, specific enough to follow without re-auditing.

## Verification
How to confirm the fix: a command, a test, or what to check in the browser.
```

## Priorities

| Priority | Accessibility | SEO |
|---|---|---|
| 1 | Blocks access (no keyboard access, missing alt on key images) | Blocks indexing or risks a penalty (duplicate content, broken canonical) |
| 2 | Significant barrier (poor contrast, missing labels) | Significant ranking impact (missing meta, poor structure) |
| 3 | Usability issue (focus order, redundant links) | Optimization (keyword targeting, internal links) |
| 4 | Minor or cosmetic | Nice to have (schema extras, small tweaks) |

## Dependencies

- Set `depends_on` when a fix needs another in place first, for example schema markup after the heading structure is fixed.
- Set `parallel_safe: false` when the fix edits a file another spec also edits.
- Group related fixes (all button fixes, say) into one spec where that avoids conflicts.

## Failure notes

When `implement-specs` can't finish a spec, it leaves it in `in-progress/` and adds:

```yaml
error: "Build failed: <message>"
error_date: "YYYY-MM-DD"
```
