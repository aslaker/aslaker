// Which EmDash the studio talks to: production by default, or this dev
// server's own under `npm run dev:local`. One target decides the hand-off,
// the Drafts tab and the editor links. Pure: the caller reads the env var
// and .dev.vars (fresh, per request) and passes them in.
import { emdashBase } from "./handoff.ts";
import type { TargetInfo, TargetKind } from "./types.ts";

/** The env var `npm run dev:local` sets. Read from process.env, never from .dev.vars. */
export const TARGET_VAR = "WRITING_STUDIO_TARGET";

/** The .dev.vars the resolver reads. */
export const TARGET_DEV_VARS = ["EMDASH_URL", "EMDASH_TOKEN", "EMDASH_LOCAL_TOKEN"] as const;
export type TargetVars = Partial<Record<(typeof TARGET_DEV_VARS)[number], string>>;

/** A usable target. `token` never leaves the server. */
export interface EmDashTarget {
	kind: TargetKind;
	origin: string;
	token: string;
}

export type TargetProblemCode = "BAD_MODE" | "NO_URL" | "BAD_URL" | "NO_TOKEN";

/** Why there's no usable target, with the kind and origin when they're known. */
export interface TargetProblem {
	error: string;
	code: TargetProblemCode;
	kind?: TargetKind;
	origin?: string;
}

export type Resolved = EmDashTarget | TargetProblem;

export const BAD_MODE = `${TARGET_VAR} has to be "local" (what npm run dev:local sets) or unset (production). Fix it and restart the dev server.`;
export const NO_URL =
	"No EmDash is set up. Set EMDASH_URL in .dev.vars to the production EmDash (https://adamslaker.dev) with EMDASH_TOKEN, or run npm run dev:local to use this dev server's EmDash (see .dev.vars.example).";
export const BAD_URL =
	"EMDASH_URL in .dev.vars has to be an http(s) origin with no path, like https://adamslaker.dev. Fix it, or run npm run dev:local to use this dev server's EmDash.";
export const NO_TOKEN =
	"Add EMDASH_TOKEN to .dev.vars: a token from the production admin, with content:read, content:write and schema:read (see .dev.vars.example).";
export const NO_LOCAL_TOKEN =
	"Add EMDASH_LOCAL_TOKEN to .dev.vars: a token from this dev server's admin, with content:read, content:write and schema:read (see .dev.vars.example).";

/**
 * The target for a request. `mode` is the TARGET_VAR value: "local" picks
 * the dev server's EmDash at `http://<host>` with EMDASH_LOCAL_TOKEN and
 * ignores EMDASH_URL and EMDASH_TOKEN; unset picks production,
 * EMDASH_URL's origin with EMDASH_TOKEN; anything else, "" included, is a problem. No
 * error message carries a token or the EMDASH_URL value.
 */
export function resolveTarget({ mode, vars, host }: { mode?: string; vars: TargetVars; host: string }): Resolved {
	if (mode === "local") {
		const origin = `http://${host}`;
		const token = vars.EMDASH_LOCAL_TOKEN;
		if (!token) return { error: NO_LOCAL_TOKEN, code: "NO_TOKEN", kind: "local", origin };
		return { kind: "local", origin, token };
	}
	if (mode !== undefined) return { error: BAD_MODE, code: "BAD_MODE" };
	if (!vars.EMDASH_URL) return { error: NO_URL, code: "NO_URL", kind: "production" };
	const origin = emdashBase(vars.EMDASH_URL);
	if (origin === null) return { error: BAD_URL, code: "BAD_URL", kind: "production" };
	const token = vars.EMDASH_TOKEN;
	if (!token) return { error: NO_TOKEN, code: "NO_TOKEN", kind: "production", origin };
	return { kind: "production", origin, token };
}

export const isProblem = (r: Resolved): r is TargetProblem => "error" in r;

/** What the page may see of a target: kind, origin, and the problem if there is one. Never the token. */
export function targetInfo(r: Resolved): TargetInfo {
	if (isProblem(r)) {
		return {
			...(r.kind ? { kind: r.kind } : {}),
			...(r.origin ? { origin: r.origin } : {}),
			problem: r.error,
		};
	}
	return { kind: r.kind, origin: r.origin };
}
