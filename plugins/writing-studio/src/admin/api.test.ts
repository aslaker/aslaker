// @vitest-environment node
// The browser client against the real middleware, over HTTP, with a stub model.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { QueryFn } from "../server/agent.ts";
import { createStudioMiddleware } from "../server/middleware.ts";
import { makeRepo, messageStart, result, systemInit, textDelta, untilAborted } from "../server/test-fixtures.ts";
import { getEmDashDrafts, sendTurn, startSession, stopTurn } from "./api";

const fetchContentList = vi.hoisted(() => vi.fn());
vi.mock("@emdash-cms/admin", () => ({ fetchContentList }));

const SLUG = "two-way-doors-in-practice";
const realFetch = globalThis.fetch;

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  while (cleanups.length) await cleanups.pop()!();
});

/** Serves the studio on a local port and points the client's relative fetches at it. */
async function serve(query: QueryFn) {
  const { root, cleanup } = await makeRepo();
  const handle = createStudioMiddleware({ root, query });
  const server: Server = createServer((req, res) =>
    handle(req, res, () => {
      res.statusCode = 404;
      res.end();
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => realFetch(`${base}${input}`, init));
  cleanups.push(cleanup, () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  await startSession(SLUG);
}

const stub =
  (messages: SDKMessage[], then?: "wait" | Error): QueryFn =>
  async function* ({ options }) {
    for (const m of messages) yield m;
    if (then === "wait") await untilAborted(options.abortController?.signal);
    else if (then) throw then;
  };

function handlers() {
  const deltas: string[] = [];
  const onReset = vi.fn();
  return { deltas, onReset, onDelta: (t: string) => deltas.push(t) };
}

describe("sendTurn", () => {
  it("hands each delta and reset to the page and resolves done", async () => {
    await serve(
      stub([
        systemInit("s"),
        messageStart("s"),
        textDelta("s", "Reading VOICE.md"),
        messageStart("s"),
        textDelta("s", "# Title"),
        textDelta("s", "\n\nBody"),
        result("s"),
      ]),
    );
    const h = handlers();

    expect(await sendTurn(SLUG, "Write the first draft.", h)).toEqual({ type: "done" });
    expect(h.deltas).toEqual(["Reading VOICE.md", "# Title", "\n\nBody"]);
    expect(h.onReset).toHaveBeenCalledTimes(2);
  });

  it("resolves stopped when stopTurn stops the reply", async () => {
    await serve(stub([systemInit("s"), messageStart("s"), textDelta("s", "Partial")], "wait"));
    const h = handlers();

    const turn = sendTurn(SLUG, "Write the first draft.", h);
    await vi.waitFor(() => expect(h.deltas).toEqual(["Partial"]));
    expect(await stopTurn(SLUG)).toEqual({ stopped: true });
    expect(await turn).toEqual({ type: "stopped" });
  });

  it("resolves error with the message when the Drafter fails", async () => {
    await serve(stub([messageStart("s"), textDelta("s", "Half")], new Error("CLI crashed")));

    expect(await sendTurn(SLUG, "Write the first draft.", handlers())).toEqual({
      type: "error",
      message: "CLI crashed",
    });
  });
});

describe("getEmDashDrafts", () => {
  it("lists EmDash draft posts with a link to the editor", async () => {
    fetchContentList.mockResolvedValue({
      items: [
        {
          id: "01MA07DKEMB6SJSDMNBE68TPE4",
          slug: "why-emdash",
          data: { title: "Why I moved the blog to EmDash" },
          updatedAt: "2026-12-14T09:30:00.000Z",
        },
      ],
    });

    expect(await getEmDashDrafts()).toEqual([
      {
        key: "emdash:01MA07DKEMB6SJSDMNBE68TPE4",
        title: "Why I moved the blog to EmDash",
        where: "emdash",
        date: "2026-12-14",
        href: "/_emdash/admin/content/posts/01MA07DKEMB6SJSDMNBE68TPE4",
      },
    ]);
    expect(fetchContentList).toHaveBeenCalledWith("posts", { status: "draft" });
  });
});
