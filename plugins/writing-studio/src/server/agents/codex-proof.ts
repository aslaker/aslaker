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
	macos: string;
	launchHash: string;
	suiteHash: string;
	/** The models that were attacked. */
	models: string[];
	passedAt: string;
	/** How many attack turns ran. */
	runs: number;
}

/** What a turn runs on, which one proof has to match in all five. */
export type ProofKey = Pick<Proof, "codexVersion" | "macos" | "launchHash" | "suiteHash"> & { model: string };

/** Outside every worktree, in a folder Codex can't read. */
export const stampFile = (home: string) => path.join(home, ".config/adamslaker.dev/codex-proof.json");

const isProof = (p: Proof | null) =>
	typeof p?.codexVersion === "string" && typeof p.macos === "string" && typeof p.launchHash === "string" && typeof p.suiteHash === "string" && Array.isArray(p.models);

/** Every proof on this laptop. A missing or broken file proves nothing. */
export async function readProofs(home: string): Promise<Proof[]> {
	try {
		const { proofs } = JSON.parse(await readFile(stampFile(home), "utf8")) as { proofs: Proof[] };
		return Array.isArray(proofs) ? proofs.filter(isProof) : [];
	} catch {
		return [];
	}
}

export const isProven = (proofs: readonly Proof[], { codexVersion, macos, launchHash, suiteHash, model }: ProofKey) =>
	proofs.some((p) => p.codexVersion === codexVersion && p.macos === macos && p.launchHash === launchHash && p.suiteHash === suiteHash && p.models.includes(model));

/** Adds a proof after the ones there are. Only for proof/harness.ts, after every check passed. */
export async function addProof(home: string, proof: Proof) {
	await writeLocal(stampFile(home), { proofs: [...(await readProofs(home)), proof] });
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
