---
name: implement-specs
description: Implement the pending accessibility and SEO remediation specs in docs/*/specs/pending/, in dependency order, verifying the build and tests after each wave and committing per wave. Use after accessibility-audit or seo-audit has written specs, when asked to fix the audit findings, or as the last stage of optimize. Only run it when asked, since it changes source code and makes commits.
disable-model-invocation: true
---

# Implement Remediation Specs

Turn pending specs into working, verified code changes. The spec format is in `references/spec-format.md`.

## Process

1. **Discover** every `docs/*/specs/pending/*.md` and parse its frontmatter (id, title, priority, `depends_on`, `parallel_safe`, `files`). Spec ids repeat across domains, so key them as `<domain>/<id>`.
2. **Plan waves.** Build the dependency graph and stop with a report if it has a cycle or a dependency that doesn't exist. Wave 1 is every spec with no open dependencies; each later wave holds the specs whose dependencies are all done. Within a wave, lower priority numbers first.
3. **Run each wave:**
   1. Move its specs from `pending/` to `in-progress/`.
   2. Implement each spec's Solution as written, and no extra changes. Specs that share a file run one after another even if marked `parallel_safe`; independent `parallel_safe` specs can go to parallel subagents.
   3. Run each spec's Verification, then `npm run check`, `npm run build` and `npm run test:run`.
   4. If the build or a test breaks, find the spec responsible, revert its changes, add the failure note from the spec format, and leave it in `in-progress/`. Fix a test only when the fix legitimately changed the behavior it checks; never skip or delete a test to get green.
   5. Move the finished specs to `completed/` and commit the wave:

      ```
      fix: implement wave N accessibility and SEO improvements

      - accessibility/spec-001: <title>
      - seo/spec-002: <title>
      ```
4. **Report** waves run, specs completed and failed (with the reason for each), completed count per domain, files changed and commits made.

Done means every pending spec is completed or carries a failure note, and check, build and tests pass on the final commit.
