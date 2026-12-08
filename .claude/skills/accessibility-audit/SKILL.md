---
name: accessibility-audit
description: Audit adamslaker.dev against WCAG 2.2 AA and write one remediation spec per issue into docs/accessibility/specs/pending/. Use when asked for an accessibility, a11y or WCAG review of the site or a component, before a redesign ships, or as the first stage of optimize. It finds and specs issues; implement-specs fixes them.
---

# Accessibility Audit

Find accessibility problems in the site and turn each into a spec another agent can implement without re-auditing.

## Process

1. **Audit.** If the `accessibility-compliance:wcag-audit-patterns` skill is available, follow it. Otherwise audit directly against WCAG 2.2 AA. Cover every component in `src/components/` and the pages in `src/pages/`, including the blog pages that EmDash renders. Check at least:
   - Color contrast for text and UI in the lime/emerald on zinc palette (`tailwind.config.mjs`), in each font the font selector offers
   - Keyboard access and visible focus, including the mobile menu and font selector
   - Landmarks, heading order, link and button names, form labels and errors (the contact form)
   - Images, icons and decorative SVGs: alt text or `aria-hidden`
   - `prefers-reduced-motion` for animation, and zoom to 200% without loss
2. **Write the report** to `docs/accessibility/audits/accessibility_report.md`: a summary, then each finding with the WCAG criterion, the file and line, and the impact. Replace an older report rather than appending.
3. **Write specs.** One per issue in `docs/accessibility/specs/pending/`, in the format in `../implement-specs/references/spec-format.md`. Skip issues a spec in `pending/`, `in-progress/` or `completed/` already covers.
4. **Report** the number of issues, specs created and the count at each priority.

Change no source code here. Fixes go through `implement-specs`, so they're reviewed as specs first.
