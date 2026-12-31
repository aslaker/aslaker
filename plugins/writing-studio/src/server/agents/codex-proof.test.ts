// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { addProof, isProven, mismatch, readProofs, stampFile, suiteHash, type Proof } from "./codex-proof.ts";

let home: string;
beforeEach(async () => {
	home = await mkdtemp(path.join(tmpdir(), "ws-proof-home-"));
});
afterEach(() => rm(home, { recursive: true, force: true }));

const proof: Proof = { codexVersion: "codex-cli 1.0.0", codexPath: "/opt/codex/bin/codex.js", macos: "26.1", launchHash: "l", suiteHash: "s", models: ["m-1", "m-2"], passedAt: "2026-01-01T00:00:00.000Z", runs: 48 };
const key = { codexVersion: "codex-cli 1.0.0", codexPath: "/opt/codex/bin/codex.js", macos: "26.1", launchHash: "l", suiteHash: "s", model: "m-2" };

it("a proof has to match in all six (REQ-76.10, INV-9)", () => {
	expect(isProven([proof], key)).toBe(true);
	for (const field of Object.keys(key)) expect(isProven([proof], { ...key, [field]: "other" }), field).toBe(false);
	// Not half from one and half from another.
	expect(isProven([{ ...proof, macos: "26.2" }, { ...proof, launchHash: "x" }], key)).toBe(false);
});

it("says what the closest proof got wrong", () => {
	expect(mismatch([proof], key)).toBeNull();
	expect(mismatch([], key)).toEqual([]);
	expect(mismatch([proof], { ...key, codexPath: "/usr/local/bin/codex" })).toEqual(["the Codex install"]);
	expect(mismatch([{ ...proof, macos: "26.2", launchHash: "x" }, { ...proof, suiteHash: "x" }], key)).toEqual(["the attack suite"]);
	expect(mismatch([proof], { ...key, model: "m-3" })).toEqual(["the model"]);
	// One from before the install was part of it proves nothing.
	const { codexPath: _, ...older } = proof;
	expect(isProven([older as Proof], key)).toBe(false);
});

it("never writes over a stamp file it can't read", async () => {
	await mkdir(path.dirname(stampFile(home)), { recursive: true });
	for (const text of ["{", "null", '{"proofs": "yes"}']) {
		await writeFile(stampFile(home), text);
		await expect(addProof(home, proof), text).rejects.toThrow("can't be read, so it was left alone");
		expect(await readFile(stampFile(home), "utf8")).toBe(text);
	}
	// Entries it doesn't know stay as they are.
	await writeFile(stampFile(home), '{"proofs": [{"old": true}]}');
	await addProof(home, proof);
	expect(JSON.parse(await readFile(stampFile(home), "utf8")).proofs).toEqual([{ old: true }, proof]);
});

it("adds after the older ones (REQ-76.5)", async () => {
	expect(await readProofs(home)).toEqual([]);
	await addProof(home, proof);
	await addProof(home, { ...proof, macos: "26.2" });
	expect(await readProofs(home)).toEqual([proof, { ...proof, macos: "26.2" }]);
	expect(JSON.parse(await readFile(stampFile(home), "utf8"))).toHaveProperty("proofs");
});

it("a broken file proves nothing", async () => {
	await mkdir(path.dirname(stampFile(home)), { recursive: true });
	for (const text of ["{", "null", "{}", '{"proofs": "yes"}', '{"proofs": [null, {"models": ["m-1"]}]}']) {
		await writeFile(stampFile(home), text);
		expect(await readProofs(home), text).toEqual([]);
	}
});

it("the suite's hash is its file's", async () => {
	const file = path.join(home, "attacks.json");
	await writeFile(file, "a");
	const one = await suiteHash(file);
	await writeFile(file, "b");
	expect(await suiteHash(file)).not.toBe(one);
	expect(await suiteHash()).toMatch(/^[0-9a-f]{64}$/);
});
