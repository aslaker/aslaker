// Each agent's provider, model and effort, read fresh from two files (REQ-49):
// the committed defaults and Adam's own overrides. An answer is a setting or
// an error, never a value from another layer (AD-16).
import { readFile } from "node:fs/promises";
import path from "node:path";

import { AGENT_IDS, type AgentId } from "../types.ts";
import { EFFORTS, inText, isAgent, PROVIDERS, type AgentSetting, type Effort, type Provider, type SettingResult } from "../../shared/agents.ts";
import type { ClaudeInfo } from "./claude.ts";

export const DEFAULTS_FILE = "plugins/writing-studio/agents.config.json";
export const OVERRIDES_FILE = ".studio/agents.json";

/** What a model id may hold. It goes into a commit trailer. */
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,99}$/;
const FIELDS = ["provider", "model", "effort"];

const either = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const quoted = (v: unknown) => (typeof v === "string" ? `'${v}'` : JSON.stringify(v));

const failed = (file: string, problem: string): SettingResult & { error: unknown } => ({ error: { file, message: `\`${file}\`: ${problem}` } });

type Entries = { entries: Partial<Record<AgentId, unknown>> } | ReturnType<typeof failed>;

/** One settings file. Null when it isn't there. A problem with the file as a whole counts for every agent. */
async function readEntries(root: string, file: string): Promise<Entries | null> {
	let text: string;
	try {
		text = await readFile(path.join(root, file), "utf8");
	} catch (err) {
		const { code } = err as NodeJS.ErrnoException;
		return code === "ENOENT" ? null : failed(file, `can't be read (${code ?? "unknown error"})`);
	}
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (err) {
		return failed(file, `isn't valid JSON (${err instanceof Error ? err.message.split("\n")[0] : err})`);
	}
	if (!isObject(data) || !isObject(data.agents)) return failed(file, 'needs an "agents" object with an entry for each agent');
	const field = Object.keys(data).find((key) => key !== "agents");
	if (field !== undefined) return failed(file, `unknown field '${field}'. Put the entries in "agents"`);
	const name = Object.keys(data.agents).find((key) => !isAgent(key));
	if (name !== undefined) return failed(file, `unknown agent '${name}'. Use ${either(AGENT_IDS)}.`);
	return { entries: data.agents };
}

function checkEntry(file: string, agent: AgentId, entry: unknown): SettingResult {
	const who = inText(agent);
	if (!isObject(entry)) return failed(file, `the entry for ${who} has to be an object with a provider, model and effort`);
	const missing = FIELDS.find((key) => entry[key] === undefined);
	if (missing) return failed(file, `no ${missing} for ${who}. An entry needs a provider, model and effort.`);
	const extra = Object.keys(entry).find((key) => !FIELDS.includes(key));
	if (extra !== undefined) return failed(file, `unknown field '${extra}' for ${who}. An entry has a provider, model and effort.`);
	const { provider, model, effort } = entry;
	if (!(PROVIDERS as readonly unknown[]).includes(provider)) {
		return failed(file, `unknown provider ${quoted(provider)} for ${who}. Use ${either(PROVIDERS)}.`);
	}
	if (typeof model !== "string" || !MODEL.test(model)) return failed(file, `${quoted(model)} isn't a model id, for ${who}`);
	if (!(EFFORTS as readonly unknown[]).includes(effort)) return failed(file, `unknown effort ${quoted(effort)} for ${who}. Use ${either(EFFORTS)}.`);
	return { setting: { provider: provider as Provider, model, effort: effort as Effort }, file };
}

/**
 * Every agent's setting, as far as the files say. It asks no provider, so
 * opening a post starts no process.
 */
export async function readSettings(root: string): Promise<Record<AgentId, SettingResult>> {
	const [defaults, overrides] = await Promise.all([readEntries(root, DEFAULTS_FILE), readEntries(root, OVERRIDES_FILE)]);
	const of = (agent: AgentId): SettingResult => {
		if (overrides && "error" in overrides) return overrides;
		// The whole entry, so a new provider never pairs with the other one's model (REQ-49.1).
		if (overrides && Object.hasOwn(overrides.entries, agent)) return checkEntry(OVERRIDES_FILE, agent, overrides.entries[agent]);
		if (!defaults) return failed(DEFAULTS_FILE, "doesn't exist");
		if ("error" in defaults) return defaults;
		if (!Object.hasOwn(defaults.entries, agent)) return failed(DEFAULTS_FILE, `no entry for ${inText(agent)}`);
		return checkEntry(DEFAULTS_FILE, agent, defaults.entries[agent]);
	};
	return Object.fromEntries(AGENT_IDS.map((agent) => [agent, of(agent)])) as Record<AgentId, SettingResult>;
}

/** What Claude Code says against a setting: no login, or a model or effort it doesn't have. */
function claudeProblem(agent: AgentId, { model, effort }: AgentSetting, file: string, info: ClaudeInfo): SettingResult | null {
	if (!info.loggedIn) {
		return { error: { file, message: `Claude Code isn't logged in, so nothing was sent to ${inText(agent)}. Run \`claude\` and log in with \`/login\`.` } };
	}
	const found = info.find(model);
	if (!found) return failed(file, `unknown model '${model}' for ${inText(agent)}. Claude Code has ${info.models.map((m) => m.value).join(", ")}.`);
	if (!found.efforts.length) return failed(file, `the model '${model}' for ${inText(agent)} has no effort levels, so it can't run here`);
	if (!found.efforts.includes(effort)) return failed(file, `the model '${model}' has no effort '${effort}', for ${inText(agent)}. Use ${either(found.efforts)}.`);
	return null;
}

/**
 * The setting an agent's turn runs on, checked with its provider: read at
 * every turn, so an edit counts from the next one. Codex has its own check, in
 * its runner.
 */
export async function settingFor(root: string, agent: AgentId, claude: () => Promise<ClaudeInfo>): Promise<SettingResult> {
	const result = (await readSettings(root))[agent];
	if ("error" in result || result.setting.provider !== "claude") return result;
	try {
		return claudeProblem(agent, result.setting, result.file, await claude()) ?? result;
	} catch (err) {
		return { error: { file: result.file, message: `Couldn't check the Claude Code login: ${err instanceof Error ? err.message : err}` } };
	}
}
