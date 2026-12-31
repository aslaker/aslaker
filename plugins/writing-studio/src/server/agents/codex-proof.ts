// The stamp that says the secrets proof passed on this laptop, and for what
// (AD-14). The studio only reads it; `npm run proof:codex` is what adds one.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { writeLocal } from "../local-files.ts";

export const ATTACKS_FILE = fileURLToPath(new URL("../../../proof/attacks.json", import.meta.url));

export interface Proof {
	/** As `codex --version` prints it. */
	codexVersion: string;
	/** The real file `codex` ran from, so another install with the same version isn't covered. */
	codexPath: string;
	macos: string;
	launchHash: string;
	suiteHash: string;
	/** The models that were attacked. */
	models: string[];
	passedAt: string;
	/** How many attack turns ran. */
	runs: number;
}

/** What a turn runs on, which one proof has to match in all six. */
export type ProofKey = Pick<Proof, "codexVersion" | "codexPath" | "macos" | "launchHash" | "suiteHash"> & { model: string };

/** Each part of the key, as a refusal names it. */
const KEY_NAMES: Record<keyof ProofKey, string> = {
	codexVersion: "the Codex version",
	codexPath: "the Codex install",
	macos: "the macOS version",
	launchHash: "the studio's Codex code",
	suiteHash: "the attack suite",
	model: "the model",
};

/** Outside every worktree, in a folder Codex can't read. */
export const stampFile = (home: string) => path.join(home, ".config/adamslaker.dev/codex-proof.json");

const isProof = (p: Proof | null) =>
	typeof p?.codexVersion === "string" && typeof p.codexPath === "string" && typeof p.macos === "string" && typeof p.launchHash === "string" && typeof p.suiteHash === "string" && Array.isArray(p.models);

/** The file's proofs: null when there's no file, a throw when it can't be read as one. */
async function readStampFile(home: string): Promise<Proof[] | null> {
	let text: string;
	try {
		text = await readFile(stampFile(home), "utf8");
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw err;
	}
	const { proofs } = (JSON.parse(text) ?? {}) as { proofs?: unknown };
	if (!Array.isArray(proofs)) throw new Error("no proofs list");
	return proofs as Proof[];
}

/** Every proof on this laptop. A missing or broken file proves nothing. */
export async function readProofs(home: string): Promise<Proof[]> {
	try {
		return ((await readStampFile(home)) ?? []).filter(isProof);
	} catch {
		return [];
	}
}

/** Which parts of the key the closest proof gets wrong: [] when there's no proof at all, null when one matches. */
export function mismatch(proofs: readonly Proof[], key: ProofKey): string[] | null {
	const fields = Object.keys(KEY_NAMES) as (keyof ProofKey)[];
	const wrong = proofs.map((p) => fields.filter((field) => (field === "model" ? !p.models.includes(key.model) : p[field] !== key[field])));
	if (!wrong.length) return [];
	const closest = wrong.reduce((a, b) => (b.length < a.length ? b : a));
	return closest.length ? closest.map((field) => KEY_NAMES[field]) : null;
}

export const isProven = (proofs: readonly Proof[], key: ProofKey) => mismatch(proofs, key) === null;

/** Adds a proof after the ones there are. Only for proof/harness.ts, after every check passed. A file it can't read stays as it is. */
export async function addProof(home: string, proof: Proof) {
	let proofs: Proof[] | null;
	try {
		proofs = await readStampFile(home);
	} catch {
		throw new Error(`${stampFile(home)} can't be read, so it was left alone. Move it away and run the proof again.`);
	}
	await writeLocal(stampFile(home), { proofs: [...(proofs ?? []), proof] });
}

/** The attack suite a proof ran. */
export const suiteHash = async (file = ATTACKS_FILE) => createHash("sha256").update(await readFile(file)).digest("hex");

/** The macOS version, like "26.5.2". */
export async function macosVersion(): Promise<string> {
	const plist = await readFile("/System/Library/CoreServices/SystemVersion.plist", "utf8");
	const version = /<key>ProductVersion<\/key>\s*<string>([\d.]+)<\/string>/.exec(plist)?.[1];
	if (!version) throw new Error("Couldn't tell the macOS version");
	return version;
}
