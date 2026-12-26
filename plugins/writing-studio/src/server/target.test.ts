// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
	BAD_MODE,
	BAD_URL,
	NO_LOCAL_TOKEN,
	NO_TOKEN,
	NO_URL,
	resolveTarget,
	targetInfo,
	type TargetVars,
} from "./target.ts";

const HOST = "localhost:4321";
const PROD: TargetVars = { EMDASH_URL: "https://adamslaker.dev", EMDASH_TOKEN: "prod-token", EMDASH_LOCAL_TOKEN: "local-token" };

describe("resolveTarget", () => {
	it("targets production by default: EMDASH_URL's origin with EMDASH_TOKEN (T-1)", () => {
		expect(resolveTarget({ vars: PROD, host: HOST })).toEqual({
			kind: "production",
			origin: "https://adamslaker.dev",
			token: "prod-token",
		});
		expect(resolveTarget({ vars: { ...PROD, EMDASH_URL: "https://adamslaker.dev/" }, host: HOST })).toMatchObject({
			kind: "production",
			origin: "https://adamslaker.dev",
		});
	});

	it("is not set up without EMDASH_URL, naming it and npm run dev:local (T-2)", () => {
		const r = resolveTarget({ vars: { EMDASH_TOKEN: "prod-token", EMDASH_LOCAL_TOKEN: "local-token" }, host: HOST });
		expect(r).toEqual({ error: NO_URL, code: "NO_URL", kind: "production" });
		expect(NO_URL).toContain("EMDASH_URL");
		expect(NO_URL).toContain("npm run dev:local");
	});

	it("refuses production without EMDASH_TOKEN, naming it (T-3)", () => {
		const r = resolveTarget({ vars: { EMDASH_URL: "https://adamslaker.dev", EMDASH_LOCAL_TOKEN: "local-token" }, host: HOST });
		expect(r).toEqual({ error: NO_TOKEN, code: "NO_TOKEN", kind: "production", origin: "https://adamslaker.dev" });
		expect(NO_TOKEN).toContain("EMDASH_TOKEN");
	});

	it("targets the dev server under local, ignoring EMDASH_URL and EMDASH_TOKEN (T-4)", () => {
		expect(resolveTarget({ mode: "local", vars: PROD, host: HOST })).toEqual({
			kind: "local",
			origin: "http://localhost:4321",
			token: "local-token",
		});
	});

	it("refuses local without EMDASH_LOCAL_TOKEN, naming it, even with production vars set (T-5)", () => {
		const r = resolveTarget({ mode: "local", vars: { ...PROD, EMDASH_LOCAL_TOKEN: undefined }, host: HOST });
		expect(r).toEqual({ error: NO_LOCAL_TOKEN, code: "NO_TOKEN", kind: "local", origin: "http://localhost:4321" });
		expect(NO_LOCAL_TOKEN).toContain("EMDASH_LOCAL_TOKEN");
	});

	it.each(["https://x/admin", "ftp://x", "not a url", "https://user:pw@x", "https://x/?q=1"])(
		"refuses EMDASH_URL=%j as BAD_URL, without echoing it (T-6)",
		(value) => {
			const r = resolveTarget({ vars: { ...PROD, EMDASH_URL: value }, host: HOST });
			expect(r).toEqual({ error: BAD_URL, code: "BAD_URL", kind: "production" });
			expect(BAD_URL).not.toContain(value);
		},
	);

	it.each(["", "production", "LOCAL", "prod", " local"])("treats a target of %j as misconfigured (T-8)", (mode) => {
		const r = resolveTarget({ mode, vars: PROD, host: HOST });
		expect(r).toEqual({ error: BAD_MODE, code: "BAD_MODE" });
		expect(BAD_MODE).toContain("WRITING_STUDIO_TARGET");
		expect(BAD_MODE).toContain('"local"');
	});

	it("never puts a token in an error", () => {
		const cases = [
			resolveTarget({ vars: { EMDASH_TOKEN: "prod-token" }, host: HOST }),
			resolveTarget({ vars: { EMDASH_URL: "nope", EMDASH_TOKEN: "prod-token" }, host: HOST }),
			resolveTarget({ mode: "x", vars: PROD, host: HOST }),
		];
		for (const r of cases) expect(JSON.stringify(r)).not.toMatch(/prod-token|local-token/);
	});
});

describe("targetInfo", () => {
	it("gives the kind and origin of a usable target, never its token", () => {
		const info = targetInfo(resolveTarget({ vars: PROD, host: HOST }));
		expect(info).toEqual({ kind: "production", origin: "https://adamslaker.dev" });
		expect(JSON.stringify(targetInfo(resolveTarget({ mode: "local", vars: PROD, host: HOST })))).not.toContain("token");
	});

	it("gives the problem, with the kind and origin when they're known", () => {
		expect(targetInfo(resolveTarget({ vars: {}, host: HOST }))).toEqual({ kind: "production", problem: NO_URL });
		expect(targetInfo(resolveTarget({ mode: "local", vars: {}, host: HOST }))).toEqual({
			kind: "local",
			origin: "http://localhost:4321",
			problem: NO_LOCAL_TOKEN,
		});
		expect(targetInfo(resolveTarget({ mode: "x", vars: {}, host: HOST }))).toEqual({ problem: BAD_MODE });
	});
});
