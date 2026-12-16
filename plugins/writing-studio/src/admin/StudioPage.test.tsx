// The page with the browser client mocked: how it handles a send that never
// reached the Drafter, and one the Drafter saved as a failure.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GardenItem, SessionView, TurnLine } from "../server/types.ts";
import { StudioPage } from "./StudioPage";

const api = vi.hoisted(() => ({
  getGarden: vi.fn(),
  getDrafts: vi.fn(),
  getEmDashDrafts: vi.fn(),
  getSession: vi.fn(),
  sendTurn: vi.fn(),
  startSession: vi.fn(),
  stopTurn: vi.fn(),
}));
vi.mock("./api", () => ({ ...api, StudioApiError: class extends Error {} }));

const SLUG = "two-way-doors-in-practice";
const idea: GardenItem = {
  slug: SLUG,
  stage: "ready",
  status: "drafting",
  title: "Two-way doors in practice",
  seed: "Most decisions are reversible.",
  point: "Decide fast when you can undo it.",
  audience: "Engineering leads",
  words: 120,
};
const at = "2026-12-16T10:00:00.000Z";
const firstRound: TurnLine[] = [
  { role: "user", text: "Write the first draft.", at },
  { role: "agent", agentId: "drafter", text: "# Two-way doors\n\nBody.", at },
];
const view = (turns: TurnLine[]): SessionView => ({
  session: {
    slug: SLUG,
    source: { garden: SLUG },
    agents: { drafter: { sdkSessionId: "sdk-1" } },
    createdAt: at,
  },
  turns,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.getGarden.mockResolvedValue([idea]);
  api.getDrafts.mockResolvedValue([]);
  api.getEmDashDrafts.mockResolvedValue([]);
});

/** Opens the page on the idea's drafting session and sends one message. */
async function send(text: string) {
  render(<StudioPage />);
  const composer = await screen.findByPlaceholderText(/Tighten it up/);
  fireEvent.change(composer, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(api.getSession).toHaveBeenCalledTimes(2));
  return composer as HTMLTextAreaElement;
}

describe("StudioPage sending a message", () => {
  it("restores the message and says so when the send never reached the Drafter", async () => {
    api.getSession.mockResolvedValue(view(firstRound));
    api.sendTurn.mockResolvedValue({
      type: "error",
      message: "A turn is already running for this idea",
    });

    const composer = await send("Tighten it up");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The message didn't go through: A turn is already running for this idea",
    );
    expect(composer.value).toBe("Tighten it up");
    expect(api.sendTurn).toHaveBeenCalledWith(SLUG, "Tighten it up", expect.any(Object));
  });

  it("shows a saved Drafter failure on its turn and leaves the composer empty", async () => {
    api.getSession
      .mockResolvedValueOnce(view(firstRound))
      .mockResolvedValueOnce(
        view([
          ...firstRound,
          { role: "user", text: "Tighten it up", at },
          { role: "agent", agentId: "drafter", text: "", at, error: "CLI crashed" },
        ]),
      );
    api.sendTurn.mockResolvedValue({ type: "error", message: "CLI crashed" });

    const composer = await send("Tighten it up");

    expect(await screen.findByText(/failed: CLI crashed/)).toBeInTheDocument();
    expect(screen.queryByText(/didn't go through/)).not.toBeInTheDocument();
    expect(composer.value).toBe("");
  });
});
