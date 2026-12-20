// @vitest-environment node
// The browser client against the real middleware, over HTTP, with a stub model.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { localDate, shapeGardenFile } from "../shared/garden.ts";

import type { QueryFn } from "../server/agent.ts";
import { createStudioMiddleware } from "../server/middleware.ts";
import {
  createdPost,
  fakeEmdash,
  fakeGit,
  handOffReply,
  makeRepo,
  messageStart,
  result,
  systemInit,
  textDelta,
  untilAborted,
} from "../server/test-fixtures.ts";
import type { AgentId, ReplyEvent } from "../server/types.ts";
import {
  beginDrafting,
  getEmDashDrafts,
  getGardenFile,
  getSession,
  handOff,
  pinVersion,
  retryPr,
  sendTurn,
  startSession,
  stopTurn,
  StudioApiError,
  writeShape,
} from "./api";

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
async function serve(
  query: QueryFn,
  slug = SLUG,
  phase?: "shaping" | "drafting",
) {
  const { root, cleanup } = await makeRepo();
  // The hand-off's slug lookup goes to a fake EmDash, not the stubbed global fetch,
  // and its PR step to a fake git and gh.
  const handle = createStudioMiddleware({ root, query, fetch: fakeEmdash().fetch, run: fakeGit().run });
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
  await startSession(slug, phase);
  return root;
}

const stub =
  (messages: SDKMessage[], then?: "wait" | Error): QueryFn =>
  async function* ({ options }) {
    for (const m of messages) yield m;
    if (then === "wait") await untilAborted(options.abortController?.signal);
    else if (then) throw then;
  };

/** Every agent replies with its model's name, so each stream is told apart. */
const panelStub: QueryFn = async function* ({ options }) {
  if (options.mcpServers && "emdash" in options.mcpServers) {
    yield* handOffReply(createdPost("01POST", "teaching-an-agent-my-voice"));
    return;
  }
  const sp = options.systemPrompt;
  const who =
    /^You are (?:the )?(\w+)/.exec(
      typeof sp === "object" && "append" in sp ? (sp.append ?? "") : "",
    )?.[1] ?? "?";
  yield systemInit(`sdk-${who}`);
  yield messageStart(`sdk-${who}`);
  yield textDelta(
    `sdk-${who}`,
    who === "Drafter"
      ? "# Teaching an agent my voice\n\nBody.\n<!-- change: First draft -->"
      : `${who} says hi`,
  );
  yield result(`sdk-${who}`);
};

function handlers() {
  const deltas: [AgentId, string][] = [];
  const replies: ReplyEvent[] = [];
  const onReset = vi.fn();
  return {
    deltas,
    replies,
    onReset,
    onDelta: (agent: AgentId, t: string) => deltas.push([agent, t]),
    onReply: (r: ReplyEvent) => replies.push(r),
  };
}

describe("sendTurn", () => {
  it("hands each delta and reset to the page with its agent and resolves done", async () => {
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

    expect(await sendTurn(SLUG, "Write the first draft.", "drafter", h)).toEqual({ type: "done" });
    expect(h.deltas).toEqual([
      ["drafter", "Reading VOICE.md"],
      ["drafter", "# Title"],
      ["drafter", "\n\nBody"],
    ]);
    expect(h.onReset).toHaveBeenCalledTimes(2);
    expect(h.onReset).toHaveBeenCalledWith("drafter");
    expect(h.replies).toEqual([
      { agent: "drafter", outcome: "done", version: 1, summary: "First draft" },
    ]);
  });

  it("streams the whole panel, each reply under its own agent (REQ-20)", async () => {
    await serve(panelStub);
    const h = handlers();

    expect(await sendTurn(SLUG, "Write the first draft.", "all", h)).toEqual({ type: "done" });
    expect(Object.fromEntries(h.deltas)).toEqual({
      drafter: "# Teaching an agent my voice\n\nBody.\n<!-- change: First draft -->",
      clio: "Clio says hi",
      editor: "Editor says hi",
      skeptic: "Skeptic says hi",
    });
    expect(h.replies.map((r) => r.agent).sort()).toEqual(["clio", "drafter", "editor", "skeptic"]);
  });

  it("sends to one agent only (REQ-21)", async () => {
    await serve(panelStub);
    const h = handlers();

    expect(await sendTurn(SLUG, "Title?", "clio", h)).toEqual({ type: "done" });
    expect(h.deltas).toEqual([["clio", "Clio says hi"]]);
  });

  it("resolves stopped when stopTurn stops the reply", async () => {
    await serve(stub([systemInit("s"), messageStart("s"), textDelta("s", "Partial")], "wait"));
    const h = handlers();

    const turn = sendTurn(SLUG, "Write the first draft.", "drafter", h);
    await vi.waitFor(() => expect(h.deltas).toEqual([["drafter", "Partial"]]));
    expect(await stopTurn(SLUG)).toEqual({ stopped: true });
    expect(await turn).toEqual({ type: "stopped" });
  });

  it("reports an agent's failure as its reply, and the turn as done", async () => {
    await serve(stub([messageStart("s"), textDelta("s", "Half")], new Error("CLI crashed")));
    const h = handlers();

    expect(await sendTurn(SLUG, "Write the first draft.", "drafter", h)).toEqual({ type: "done" });
    expect(h.replies).toEqual([{ agent: "drafter", outcome: "error", error: "CLI crashed" }]);
  });

  it("resolves error with the server's message when the message doesn't go through", async () => {
    await serve(stub([]));

    expect(await sendTurn(SLUG, "Hi", "everyone" as never, handlers())).toEqual({
      type: "error",
      message: expect.stringMatching(/Unknown target/),
    });
  });
});

describe("pinVersion and handOff", () => {
  const TITLED = "teaching-an-agent-my-voice";

  it("pins a version and hands it off, returning the session (REQ-24, REQ-28)", async () => {
    const root = await serve(panelStub, TITLED);
    await writeFile(path.join(root, ".dev.vars"), "EMDASH_TOKEN=test-token\n");
    await sendTurn(TITLED, "Write the first draft.", "drafter", handlers());

    expect((await pinVersion(TITLED, 1)).session.pinned).toBe(1);
    expect((await handOff(TITLED)).session.handoff).toMatchObject({
      postId: "01POST",
      slug: TITLED,
      firstDraft: "written",
      pr: { url: expect.stringMatching(/^https:\/\/github\.com\//) },
    });
    // Already recorded: a retry answers the session as it is.
    expect((await retryPr(TITLED)).session.handoff?.pr).toMatchObject({ url: expect.any(String) });
  });

  it("throws StudioApiError with the server's status and reason", async () => {
    await serve(panelStub, TITLED);
    await sendTurn(TITLED, "Write the first draft.", "drafter", handlers());

    await expect(pinVersion(TITLED, 7)).rejects.toMatchObject({ status: 404 });
    const noPin = await handOff(TITLED).catch((e: unknown) => e);
    expect(noPin).toBeInstanceOf(StudioApiError);
    expect(noPin).toMatchObject({ status: 409, message: "Pin a version first" });

    await expect(retryPr(TITLED)).rejects.toMatchObject({ status: 409 });
    await pinVersion(TITLED, 1);
    await expect(handOff(TITLED)).rejects.toMatchObject({
      status: 412,
      message: "Add EMDASH_TOKEN to .dev.vars (see .dev.vars.example)",
    });
  });
});

/** Clio and the Skeptic end each reply with a proposal; the prompt is echoed so the card shows. */
const shapingStub: QueryFn = async function* ({ prompt, options }) {
  const sp = options.systemPrompt;
  const who =
    /^You are (?:the )?(\w+)/.exec(
      typeof sp === "object" && "append" in sp ? (sp.append ?? "") : "",
    )?.[1] ?? "?";
  const card = /<card>\n([\s\S]*?)\n<\/card>/.exec(prompt)?.[1] ?? "";
  yield systemInit(`sdk-${who}`);
  yield messageStart(`sdk-${who}`);
  yield textDelta(
    `sdk-${who}`,
    who === "Clio"
      ? `Saw ${card.split("\n")[0]}.\n<proposal>{"title":"Hers"}</proposal>`
      : `Who?\n<proposal>{"point":"P","audience":"A"}</proposal>`,
  );
  yield result(`sdk-${who}`);
};

describe("shaping", () => {
  const FULL = { title: "Mine", point: "P", audience: "A" };

  it("starts a shaping session and streams the shapers' replies with their proposals (REQ-12, REQ-14)", async () => {
    await serve(shapingStub, SLUG, "shaping");
    expect((await getSession(SLUG))?.session.phase).toBe("shaping");
    const h = handlers();

    expect(
      await sendTurn(SLUG, "Help me shape this idea.", "all", h, {
        card: { title: "Typed", point: "", audience: "" },
      }),
    ).toEqual({ type: "done" });
    expect(Object.fromEntries(h.deltas)).toEqual({
      clio: 'Saw title: Typed.\n<proposal>{"title":"Hers"}</proposal>',
      skeptic: 'Who?\n<proposal>{"point":"P","audience":"A"}</proposal>',
    });
    expect(h.replies.sort((a, b) => a.agent.localeCompare(b.agent))).toEqual([
      { agent: "clio", outcome: "done", proposal: { title: "Hers" } },
      { agent: "skeptic", outcome: "done", proposal: { point: "P", audience: "A" } },
    ]);
  });

  it("reads the garden file, writes the card and moves on to drafting (REQ-16, REQ-17)", async () => {
    const root = await serve(shapingStub, SLUG, "shaping");
    await sendTurn(SLUG, "Help me shape this idea.", "all", handlers());
    const text = await getGardenFile(SLUG);
    expect(text).toBe(
      await readFile(path.join(root, "digital-garden", `${SLUG}.md`), "utf8"),
    );

    const preview = shapeGardenFile(text, FULL, { notes: [], today: localDate() }).text;
    const shaped = await writeShape(SLUG, { ...FULL, notes: false, preview });
    expect(shaped.text).toBe(preview);
    expect(shaped.item).toMatchObject({ status: "ready", title: "Mine", shaping: true });
    expect(shaped.view.session.shaped).toEqual({ through: 3, at: expect.any(String) });

    const view = await beginDrafting(SLUG);
    expect(view.session).toMatchObject({ phase: "drafting", agents: {} });
  });

  it("throws StudioApiError with the server's reason for a stale preview or a second switch", async () => {
    await serve(shapingStub, SLUG, "shaping");
    const stale = await writeShape(SLUG, { ...FULL, notes: false, preview: "old" }).catch((e: unknown) => e);
    expect(stale).toBeInstanceOf(StudioApiError);
    expect(stale).toMatchObject({ status: 409, message: expect.stringMatching(/changed since the preview/) });
    await expect(getGardenFile("no-such-idea")).rejects.toMatchObject({ status: 404 });
    await beginDrafting(SLUG);
    await expect(beginDrafting(SLUG)).rejects.toMatchObject({ status: 409 });
    await expect(startSession(SLUG, "shaping")).rejects.toMatchObject({ status: 409 });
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
