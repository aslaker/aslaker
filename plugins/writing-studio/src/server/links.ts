// Checks the links in a post for the preflight (REQ-91, REQ-92). An outside
// agent can plant a link, and a GET to this laptop or its network can do
// things: every host is looked up first, and a private address is never asked.
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

import { markdownLanguage } from "@codemirror/lang-markdown";

import type { CheckedLink } from "../shared/preflight.ts";
import { SITE_ORIGIN } from "../../../../src/lib/posts.ts";

/** Every address a host name has. Rejects with the system's code, like ENOTFOUND. */
export type Lookup = (host: string) => Promise<{ address: string }[]>;
type Verdict = Pick<CheckedLink, "result" | "why">;

const TIMEOUT_MS = 10_000;
const AT_ONCE = 6;
const MAX_REDIRECTS = 5;
const KEEP_PASS_MS = 5 * 60_000;
const KEEP_OTHER_MS = 60_000;

// Two lists: in one, every IPv4 address matches the IPv6 range that maps them.
const PRIVATE = { ipv4: new BlockList(), ipv6: new BlockList() };
for (const [net, bits] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["224.0.0.0", 4],
	["240.0.0.0", 4],
] as const) PRIVATE.ipv4.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
	// "::", "::1" and IPv4 addresses written as IPv6, in both ways.
	["::", 96],
	["::ffff:0:0", 96],
	["64:ff9b::", 96],
	["fc00::", 7],
	["fe80::", 10],
	["fec0::", 10],
	["ff00::", 8],
] as const) PRIVATE.ipv6.addSubnet(net, bits, "ipv6");

export function isPrivate(address: string): boolean {
	const plain = address.replace(/%.*$/, "");
	const version = isIP(plain);
	if (version === 0) return true;
	const family = version === 6 ? "ipv6" : "ipv4";
	return PRIVATE[family].check(plain, family);
}

const entities: Record<string, string> = { "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" };
const decoded = (text: string) => text.replace(/&(?:amp|quot|#39|lt|gt);/g, (e) => entities[e]!);

/** Every address the Markdown links to or shows, once each, as written: links, images, autolinks, reference definitions, and href and src in HTML. Nothing in code or comments. */
export function linksIn(markdown: string): string[] {
	const found: string[] = [];
	markdownLanguage.parser.parse(markdown).iterate({
		enter(node) {
			const text = () => markdown.slice(node.from, node.to);
			if (node.name === "HTMLBlock" || node.name === "HTMLTag") {
				for (const m of text().replace(/<!--[\s\S]*?-->/g, "").matchAll(/(?<=[\s"'])(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) found.push(decoded((m[1] ?? m[2] ?? m[3])!.trim()));
			} else if (node.name === "URL") {
				const { parent, prevSibling } = node.node;
				const before = prevSibling?.name === "LinkMark" ? markdown.slice(prevSibling.from, prevSibling.to) : "";
				const inLink = parent?.name === "Link" || parent?.name === "Image";
				const destination = parent?.name === "LinkReference" || (inLink && before.endsWith("("));
				if (destination) found.push(decoded(text().replace(/^<([\s\S]*)>$/, "$1").replace(/\\([!-/:-@[-`{-~])/g, "$1")));
				// The text of a link that goes elsewhere. "[x]" alone has two marks, and isn't one.
				else if (inLink && (parent.getChild("LinkLabel") || parent.getChildren("LinkMark").length > 2)) return;
				// On its own in the text: an address, or "www." and an e-mail address, which only look like one.
				else if (/^[a-z][a-z0-9+.-]*:/i.test(text())) found.push(decoded(text()));
				else if (/^www\./i.test(text())) found.push(`http://${text()}`);
			}
		},
	});
	return [...new Set(found)].filter((link) => link && !/^(?:#|mailto:|tel:)/i.test(link));
}

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code ?? (err as { cause?: { code?: string } } | null)?.cause?.code;

class NoHost extends Error {}

export interface LinkChecker {
	/** Checks a post's links. `published` are the slugs this worktree publishes. `fresh` asks again whatever was asked before. */
	check(slug: string, markdown: string, published: ReadonlySet<string>, options?: { fresh?: boolean }): Promise<CheckedLink[]>;
}

export function createLinkChecker({
	fetch: fetchFn = (input, init) => globalThis.fetch(input, init),
	lookup: lookUp = (host) => lookup(host, { all: true }),
	timeoutMs = TIMEOUT_MS,
	now = Date.now,
}: { fetch?: typeof fetch; lookup?: Lookup; timeoutMs?: number; now?: () => number } = {}): LinkChecker {
	/** What was asked before, by address. */
	const known = new Map<string, { verdict: Verdict; at: number }>();

	/** Throws unless every address of the host is a public one. */
	async function assertPublic(url: URL) {
		const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
		let addresses: { address: string }[];
		try {
			addresses = isIP(host) ? [{ address: host }] : await lookUp(host);
		} catch (err) {
			if (codeOf(err) === "ENOTFOUND") throw new NoHost(host);
			throw err;
		}
		if (!addresses.length || addresses.some(({ address }) => isPrivate(address))) throw new Error("a private address, not checked");
	}

	async function follow(start: URL, signal: AbortSignal): Promise<Verdict> {
		let url = start;
		for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
			if (url.protocol !== "https:" && url.protocol !== "http:") return { result: "warn", why: "not a web address, not checked" };
			await assertPublic(url);
			signal.throwIfAborted();
			const res = await fetchFn(url, { redirect: "manual", signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; link-check)", Accept: "*/*" } });
			// Only the status counts.
			void res.body?.cancel().catch(() => {});
			const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
			if (next === null) {
				if (res.status === 404 || res.status === 410) return { result: "fail", why: String(res.status) };
				return res.status >= 200 && res.status < 300 ? { result: "pass", why: "" } : { result: "warn", why: `answered ${res.status}, so check it yourself` };
			}
			url = new URL(next, url);
		}
		return { result: "warn", why: "too many redirects, so check it yourself" };
	}

	async function ask(url: URL): Promise<Verdict> {
		const signal = AbortSignal.timeout(timeoutMs);
		const late = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
		late.catch(() => {});
		try {
			// A lookup can't be stopped, so the wait for it is.
			return await Promise.race([follow(url, signal), late]);
		} catch (err) {
			if (signal.aborted) return { result: "warn", why: "timed out, so check it yourself" };
			if (err instanceof NoHost) {
				// With no network, no host is found.
				const online = await Promise.race([lookUp(new URL(SITE_ORIGIN).hostname), late]).then(
					() => true,
					() => false,
				);
				return online ? { result: "fail", why: `no host named ${err.message}` } : { result: "warn", why: "this laptop is offline, so it wasn't checked" };
			}
			const code = codeOf(err);
			return { result: "warn", why: code ? `couldn't connect (${code}), so check it yourself` : err instanceof Error && !(err instanceof TypeError) ? err.message : "couldn't connect, so check it yourself" };
		}
	}

	async function checkOne(link: string, slug: string, published: ReadonlySet<string>, fresh: boolean): Promise<CheckedLink> {
		let url: URL;
		try {
			url = new URL(link, `${SITE_ORIGIN}/blog/${slug}`);
		} catch {
			return { link, result: "fail", why: "not a valid address" };
		}
		if (url.origin === SITE_ORIGIN) {
			const post = /^\/blog\/([^/]+?)(?:\.md)?\/?$/.exec(url.pathname)?.[1];
			// This post, and one that goes live with it, aren't on the site yet.
			if (post !== undefined && (post === slug || published.has(post))) return { link, result: "pass", why: "" };
		}
		url.hash = "";
		const kept = known.get(url.href);
		if (!fresh && kept && now() - kept.at < (kept.verdict.result === "pass" ? KEEP_PASS_MS : KEEP_OTHER_MS)) return { link, ...kept.verdict };
		const verdict = await ask(url);
		known.set(url.href, { verdict, at: now() });
		return { link, ...verdict };
	}

	return {
		async check(slug, markdown, published, { fresh = false } = {}) {
			const links = linksIn(markdown);
			const results: CheckedLink[] = [];
			let next = 0;
			const worker = async () => {
				for (let i = next++; i < links.length; i = next++) results[i] = await checkOne(links[i]!, slug, published, fresh);
			};
			await Promise.all(Array.from({ length: Math.min(AT_ONCE, links.length) }, worker));
			return results;
		},
	};
}
