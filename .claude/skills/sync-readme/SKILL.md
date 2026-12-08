---
name: sync-readme
description: Update the "active quests" project list in README.md (Adam's GitHub profile README) from the projects in src/data/site-data.ts. Use whenever projects in site-data.ts change, when the README's project list looks out of date, or when the PR Validation workflow runs it on a pull request.
---

# Sync the README Project List

Keep the README's project list in step with the site. Only the text between `<!-- BEGIN ACTIVE_QUESTS -->` and `<!-- END ACTIVE_QUESTS -->` in `README.md` is yours to change; leave the rest of the README alone.

## Process

1. **Read the projects** from the exported `projects` array in `src/data/site-data.ts`. Ignore anything commented out with `//`.
2. **Group them by `phase`:**
   - **Building Now:** `building` and `iterating`
   - **Strategic Projects:** `architecture` and `design`
   - Leave out `concept` and `deployed`. A column with no projects reads `Coming soon...`.
3. **Write each line** as `- **<title>** - <shortDescription> *(<phase>)*`, keeping the order the projects have in `site-data.ts`.
   - Use the `title` field exactly. Never derive a name from `id`, a URL or a repo name, because some projects are listed under a different public name than their domain.
   - Link the title to `demoUrl`, or to `githubUrl` when there's no demo, or leave it bold with no link when both are null.
4. **Replace the block** between the markers, keeping this layout:

   ```markdown
   <table>
   <tr>
   <td width="50%" valign="top">

   ### Building Now
   - **[Title](url)** - Short description *(building)*

   </td>
   <td width="50%" valign="top">

   ### Strategic Projects
   Coming soon...

   </td>
   </tr>
   </table>
   ```
5. **Change nothing else.** If the result matches what's there, leave the file untouched. If the markers are missing, stop and report it rather than guessing where the list goes.

Blog posts live in EmDash, not `site-data.ts` (its `writings` export is always empty), so the README doesn't list them.
