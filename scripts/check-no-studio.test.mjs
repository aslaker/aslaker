// @vitest-environment node
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { findStudioCode } from './check-no-studio.mjs'

const script = fileURLToPath(new URL('./check-no-studio.mjs', import.meta.url))
const run = promisify(execFile)

/** @type {string[]} */
const dirs = []
afterEach(async () => {
	while (dirs.length) await rm(/** @type {string} */ (dirs.pop()), { recursive: true, force: true })
})

/** @param {Record<string, string>} files */
async function dist(files) {
	const dir = await mkdtemp(path.join(tmpdir(), 'check-no-studio-'))
	dirs.push(dir)
	for (const [name, text] of Object.entries(files)) {
		await mkdir(path.dirname(path.join(dir, name)), { recursive: true })
		await writeFile(path.join(dir, name), text)
	}
	return dir
}

const clean = {
	'client/index.html': '<h1>Adam Slaker</h1>',
	'server/entry.mjs': 'export default { fetch() {} }',
	'client/_astro/app.js': 'console.log("studio apartment")',
}

describe('findStudioCode', () => {
	it('finds nothing in a clean build', async () => {
		expect(await findStudioCode(await dist(clean))).toEqual([])
	})

	it('names every file that mentions the studio, in nested folders too', async () => {
		const dir = await dist({
			...clean,
			'client/_astro/plugins.js': 'import("@local/emdash-writing-studio/admin")',
			'server/chunks/routes.mjs': 'fetch("/__studio/garden")',
			'server/chunks/id.mjs': 'const id = "writing-studio"',
		})
		expect(await findStudioCode(dir)).toEqual([
			{ file: path.join('client', '_astro', 'plugins.js'), markers: ['writing-studio', 'emdash-writing-studio'] },
			{ file: path.join('server', 'chunks', 'id.mjs'), markers: ['writing-studio'] },
			{ file: path.join('server', 'chunks', 'routes.mjs'), markers: ['__studio'] },
		])
	})
})

describe('check-no-studio.mjs', () => {
	it('exits 0 when the build has no studio code', async () => {
		const { stdout } = await run('node', [script, await dist(clean)])
		expect(stdout).toMatch(/no Writing Studio code/)
	})

	it('exits 1 and names each file with a hit', async () => {
		const dir = await dist({ ...clean, 'server/chunks/routes.mjs': 'fetch("/__studio/garden")' })
		const failure = await run('node', [script, dir]).then(
			() => null,
			(/** @type {{ code: number, stderr: string }} */ err) => err,
		)
		expect(failure?.code).toBe(1)
		expect(failure?.stderr).toContain(path.join(dir, 'server', 'chunks', 'routes.mjs'))
		expect(failure?.stderr).not.toContain('index.html')
	})

	it('exits 1 when the folder is missing', async () => {
		const failure = await run('node', [script, path.join(tmpdir(), 'no-such-dist-folder')]).then(
			() => null,
			(/** @type {{ code: number }} */ err) => err,
		)
		expect(failure?.code).toBe(1)
	})
})
