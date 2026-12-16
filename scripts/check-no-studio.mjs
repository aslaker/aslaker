#!/usr/bin/env node
// Fails the build when the production output contains Writing Studio code.
// The studio is dev-only (docs/plans/2026-12-15-writing-studio.md), so any
// hit means it leaked into the build. `npm run build` runs this after
// `astro build`.
//
// Usage: node scripts/check-no-studio.mjs [dir]   (dir defaults to dist)
// Exits 1 and names each file with a hit; exits 0 when there are none.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const STUDIO_MARKERS = ['writing-studio', '__studio', 'emdash-writing-studio']

/**
 * Every file under `dir` that mentions the studio, with paths relative to `dir`.
 * @param {string} dir
 * @returns {Promise<{ file: string, markers: string[] }[]>}
 */
export async function findStudioCode(dir) {
	const hits = []
	for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue
		const file = path.join(entry.parentPath, entry.name)
		const content = await readFile(file)
		const markers = STUDIO_MARKERS.filter((m) => content.includes(m))
		if (markers.length) hits.push({ file: path.relative(dir, file), markers })
	}
	return hits.sort((a, b) => a.file.localeCompare(b.file))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const dir = process.argv[2] ?? 'dist'
	let hits
	try {
		hits = await findStudioCode(dir)
	} catch (err) {
		console.error(`check-no-studio: can't read ${dir}: ${err instanceof Error ? err.message : err}`)
		process.exit(1)
	}
	if (hits.length) {
		console.error(`check-no-studio: Writing Studio code found in ${dir}/. It must only exist under astro dev.`)
		for (const { file, markers } of hits) console.error(`  ${path.join(dir, file)} (${markers.join(', ')})`)
		process.exit(1)
	}
	console.log(`check-no-studio: no Writing Studio code in ${dir}/.`)
}
