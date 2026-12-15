---
id: spec-021
title: State location and roles on the home page
priority: 3
domain: seo
depends_on: [spec-019, spec-020]
blocks: []
parallel_safe: false
files:
  - src/pages/index.astro
  - src/data/site-data.ts
  - src/components/sections/hero/Hero.tsx
seo_category: meta
impact: medium
effort: low
---

## Problem
The home title, description and body never say where Adam is. The body doesn't use "fractional CTO" until a card near the bottom, and the headings "Projects" and "My Interests" describe nothing.

## Reference
Title, H1 area and headings are the strongest on-page signals for the name and role searches the home page owns.

## Solution
1. Title: "Adam Slaker | AI Consultant & Agentic Engineer in Madison, WI".
2. Description, under 160 characters: "Adam Slaker is an AI consultant, agentic engineer and fractional CTO in Madison, Wisconsin, working with teams locally and remotely."
3. One visible line under the hero title naming Madison, Wisconsin.
4. Link to `/about` and `/consulting` from their sections.
5. Keep the site's voice; show Adam the copy before committing.

## Verification
`home HTML names Madison` passes and the title is under 70 characters.
