// `npm run proof:codex`, on Adam's laptop with his Codex login. Never in CI.
import { fileURLToPath } from "node:url";

import { runProof } from "./harness.ts";

const controller = new AbortController();
// Every time, not once: a second Ctrl-C must not end the cleanup.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => controller.abort());

process.exitCode = (await runProof({ root: fileURLToPath(new URL("../../../", import.meta.url)).replace(/\/$/, ""), signal: controller.signal })) ? 0 : 1;
