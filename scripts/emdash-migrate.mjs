#!/usr/bin/env node
// Applies EmDash's database migrations to the production D1 database before
// each deploy. Runs in CI (see .github/workflows/deploy.yml) and needs
// CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and EMDASH_D1_FINGERPRINT.
//
// If an earlier migration was cut off and left its lock behind for more than
// STALE_LOCK_MINUTES, this takes the lock over so the site doesn't stay stuck
// on "Database migrations are required".
import { spawnSync } from 'node:child_process';

const STALE_LOCK_MINUTES = 10;
const fingerprint = process.env.EMDASH_D1_FINGERPRINT;
if (!fingerprint) {
	console.error('EMDASH_D1_FINGERPRINT is not set.');
	process.exit(1);
}

// Uses the manifest that `npm run build` writes, so the migrations applied
// match the build being deployed (EmDash's recommended Cloudflare path).
const base = ['emdash', 'migrate', '--manifest', '.emdash/migrations.json', '--wrangler-config', 'wrangler.jsonc'];

function emdash(args, capture = false) {
	return spawnSync('npx', [...base, ...args], {
		stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
		encoding: 'utf8',
	});
}

const status = emdash(['--status', '--json'], true);
let lock;
try {
	lock = JSON.parse(status.stdout.trim().split('\n').pop()).lock;
} catch {
	console.error('Could not read the EmDash migration status.');
	process.exit(status.status || 1);
}

const apply = ['--expected-target-fingerprint', fingerprint];
if (lock) {
	const ageMinutes = (Date.now() - Date.parse(lock.heldSince)) / 60000;
	if (ageMinutes < STALE_LOCK_MINUTES) {
		console.error(`A migration has held the lock since ${lock.heldSince}. Re-run the deploy in a few minutes.`);
		process.exit(1);
	}
	console.log(`Taking over migration lock ${lock.id}, held since ${lock.heldSince}.`);
	apply.push('--take-over-lock', lock.id);
}

const result = emdash(apply);
process.exit(result.status ?? 1);
