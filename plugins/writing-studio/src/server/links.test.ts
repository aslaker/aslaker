// @vitest-environment node
// The preflight's link checks, with a fake fetch and DNS: nothing here uses the network.
import { describe, expect, it, vi } from "vitest";

import { createLinkChecker, isPrivate, linksIn } from "./links.ts";

const notFound = (code = "ENOTFOUND") => Object.assign(new Error("getaddrinfo"), { code });

function checker({ hosts = {}, pages = {}, timeoutMs, now }: { hosts?: Record<string, string | Error>; pages?: Record<string, number | [number, string] | Error | "never">; timeoutMs?: number; now?: () => number } = {}) {
	const lookup = vi.fn(async (host: string) => {
		const found = hosts[host] ?? "93.184.216.34";
		if (found instanceof Error) throw found;
		return [{ address: found }];
	});
	let open = 0;
	let most = 0;
	const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
		most = Math.max(most, ++open);
		await new Promise((resolve) => setTimeout(resolve, 1));
		open--;
		const page = pages[String(input)] ?? 200;
		if (page === "never") return new Promise<never>((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason)));
		if (page instanceof Error) throw page;
		const [status, location] = Array.isArray(page) ? page : [page];
		return new Response("body", { status, headers: location ? { location } : {} });
	});
	const links = createLinkChecker({ fetch: fetch as never, lookup, timeoutMs, now });
	return {
		fetch,
		lookup,
		most: () => most,
		asked: () => fetch.mock.calls.map(([url]) => String(url)),
		check: (markdown: string, { published = [] as string[], fresh = false } = {}) => links.check("a", markdown, new Set(published), { fresh }),
	};
}

describe("linksIn", () => {
	it("finds links, images, autolinks, definitions and HTML, once each", () => {
		const markdown = [
			"[one](https://one.dev/a_(b) \"title\") and [one again](https://one.dev/a_(b)) ![pic](<img one.png>)",
			"<https://auto.dev> https://bare.dev/x, www.www.dev [www.not-this.dev](/local)",
			"[ref][r] [r2]",
			"",
			"[r]: https://ref.dev 'T'",
			"[r2]: ../up",
			"",
			"Text <a href=\"https://html.dev?a=1&amp;b=2\">x</a> <img alt='' src='i.png'>",
			"",
			"<div>",
			"<a data-href=\"no.dev\" href=unquoted.html>y</a> <!-- <a href=\"commented.dev\"> -->",
			"</div>",
		].join("\n");
		expect(linksIn(markdown)).toEqual(["https://one.dev/a_(b)", "img one.png", "https://auto.dev", "https://bare.dev/x", "http://www.www.dev", "/local", "https://ref.dev", "../up", "https://html.dev?a=1&b=2", "i.png", "unquoted.html"]);
	});

	it("skips anchors, mail, phone numbers and anything in code", () => {
		expect(linksIn("[a](#x) [b](mailto:a@b.co) [c](tel:+1) <me@b.co> me@b.co `[d](d.dev)`\n\n```\n[e](https://e.dev)\n```\n\n    [f](https://f.dev)\n\n[ ] todo")).toEqual([]);
	});
});

describe("checking", () => {
	it("fails 404, 410 and a host that doesn't resolve, and only warns for the rest (REQ-91, REQ-92)", async () => {
		const c = checker({
			hosts: { "gone.dev": notFound(), "slow-dns.dev": notFound("EAI_AGAIN") },
			pages: { "https://x.dev/404": 404, "https://x.dev/410": 410, "https://x.dev/403": 403, "https://refused.dev/": new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }) },
		});
		// A Response can't have the status 999, so this one is made by hand.
		c.fetch.mockImplementationOnce(async () => ({ status: 999, headers: new Headers(), body: null }) as never);
		const results = await c.check("[l](https://linkedin.com/in/x)");
		expect(results).toEqual([{ link: "https://linkedin.com/in/x", result: "warn", why: "answered 999, so check it yourself" }]);
		const rest = await c.check("<https://x.dev/ok> <https://x.dev/404> <https://x.dev/410> <https://gone.dev> <https://x.dev/403> <https://refused.dev/> <https://slow-dns.dev> [bad](http://)");
		expect(rest.map(({ result, why }) => [result, why])).toEqual([
			["pass", ""],
			["fail", "404"],
			["fail", "410"],
			["fail", "no host named gone.dev"],
			["warn", "answered 403, so check it yourself"],
			["warn", "couldn't connect (ECONNREFUSED), so check it yourself"],
			["warn", "couldn't connect (EAI_AGAIN), so check it yourself"],
			["fail", "not a valid address"],
		]);
	});

	it("warns on a timeout, also while the host is looked up", async () => {
		const c = checker({ pages: { "https://slow.dev/": "never" }, timeoutMs: 30 });
		expect(await c.check("<https://slow.dev/>")).toMatchObject([{ result: "warn", why: expect.stringContaining("timed out") }]);
		c.lookup.mockImplementationOnce(() => new Promise(() => {}));
		expect(await c.check("<https://stuck.dev/>")).toMatchObject([{ result: "warn", why: expect.stringContaining("timed out") }]);
	});

	it("only warns when this laptop is offline", async () => {
		const c = checker({ hosts: { "x.dev": notFound(), "adamslaker.dev": notFound() } });
		expect(await c.check("<https://x.dev>")).toMatchObject([{ result: "warn", why: expect.stringContaining("offline") }]);
	});

	it("passes this post and the posts this worktree publishes, and asks the live site for the rest", async () => {
		const c = checker({ pages: { "https://adamslaker.dev/blog/draft": 404, "https://adamslaker.dev/blog/x/deeper": 404 } });
		const results = await c.check("[a](/blog/a#top) [b](b) [md](https://adamslaker.dev/blog/b.md?x) [draft](/blog/draft) [home](/) [deep](x/deeper)", { published: ["b"] });
		expect(results.map((r) => [r.link, r.result])).toEqual([["/blog/a#top", "pass"], ["b", "pass"], ["https://adamslaker.dev/blog/b.md?x", "pass"], ["/blog/draft", "fail"], ["/", "pass"], ["x/deeper", "fail"]]);
		expect(c.asked().sort()).toEqual(["https://adamslaker.dev/", "https://adamslaker.dev/blog/draft", "https://adamslaker.dev/blog/x/deeper"]);
	});

	it("never asks a private address, also not after a redirect", async () => {
		const c = checker({ hosts: { "evil.dev": "127.0.0.1", localhost: "::1", "lan.dev": "192.168.1.1" }, pages: { "https://hop.dev/": [302, "http://localhost:4321/__studio/sync"], "https://hop2.dev/": [301, "http://[::ffff:10.0.0.1]/"] } });
		const results = await c.check("<http://evil.dev/> <http://localhost:4321/x> <http://lan.dev> <http://127.1/> <http://0x7f000001/> <http://169.254.169.254/> <http://[::1]/> <https://hop.dev/> <https://hop2.dev/>");
		for (const r of results) expect(r).toMatchObject({ result: "warn", why: "a private address, not checked" });
		expect(results).toHaveLength(9);
		expect(c.asked()).toEqual(["https://hop.dev/", "https://hop2.dev/"]);
	});

	it("follows up to 5 redirects by hand, and reads no other kind of address", async () => {
		const chain = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`https://r.dev/${i}`, [302, `/${i + 1}`] as [number, string]]));
		const c = checker({ pages: { ...chain, "https://to-404.dev/": [301, "https://x.dev/404"], "https://x.dev/404": 404, "https://file.dev/": [302, "file:///etc/hosts"] } });
		const results = await c.check("<https://r.dev/3> <https://r.dev/0> <https://to-404.dev/> <https://file.dev/> [ftp](ftp://x.dev)");
		expect(results.map((r) => [r.result, r.why])).toEqual([
			["pass", ""],
			["warn", expect.stringContaining("too many redirects")],
			["fail", "404"],
			["warn", expect.stringContaining("not a web address")],
			["warn", expect.stringContaining("not a web address")],
		]);
		for (const [, init] of c.fetch.mock.calls) {
			expect(init).toMatchObject({ redirect: "manual" });
			expect(JSON.stringify(init!.headers)).not.toMatch(/adam|studio/i);
		}
	});

	it("asks 6 at a time, keeps passes for 5 minutes and the rest for 1, and asks again when fresh", async () => {
		let time = 0;
		const c = checker({ pages: { "https://x.dev/404": 404 }, now: () => time });
		await c.check(Array.from({ length: 20 }, (_, i) => `<https://n.dev/${i}>`).join(" "));
		expect(c.most()).toBe(6);
		c.fetch.mockClear();
		const both = "<https://x.dev/ok#one> <https://x.dev/404>";
		await c.check(both);
		await c.check(both.replace("#one", "#two"));
		expect(c.asked()).toHaveLength(2);
		time = 61_000;
		await c.check(both);
		expect(c.asked()).toHaveLength(3);
		await c.check(both, { fresh: true });
		expect(c.asked()).toHaveLength(5);
		time += 5 * 60_000;
		await c.check(both);
		expect(c.asked()).toHaveLength(7);
	});
});

it("knows private addresses in every range", () => {
	for (const address of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1%en0", "fd00::1", "ff02::1", "::ffff:127.0.0.1", "::7f00:1", "nonsense"]) expect(isPrivate(address), address).toBe(true);
	for (const address of ["93.184.216.34", "172.32.0.1", "2606:4700::1111"]) expect(isPrivate(address), address).toBe(false);
});
