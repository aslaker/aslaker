// JSON files in .studio/: local working state that never reaches a commit (AD-11).
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/** Whole or not at all, so a crash never leaves half a file. */
export async function writeLocal(file: string, data: object) {
	await mkdir(path.dirname(file), { recursive: true });
	const temp = `${file}.${process.pid}.tmp`;
	await writeFile(temp, `${JSON.stringify(data, null, "\t")}\n`);
	await rename(temp, file);
}
