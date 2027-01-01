// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song/demo";
import type { ProjectStore } from "@composer/song";
import { createInitialStore } from "@composer/song/store";
import { mockComposerApi } from "../../../test/composer-api";

const chat = vi.hoisted(() => ({
  messages: [] as unknown[],
  earlierMessages: [],
  chatEndIds: new Set(),
  error: undefined as Error | undefined,
  isBusy: true,
  cost: { chatUsd: 0, musicUsd: 0, hasUnpriced: false },
  sendChatMessage: vi.fn(),
  retryLastTurn: vi.fn(),
  stoppedForMessage: undefined as Error | undefined,
  isLastOutside: false,
  hasOutsideMessages: false,
  trustOutsideMessages: vi.fn(),
  resumeReply: vi.fn(),
  connection: "ok",
  stop: vi.fn(),
  clearError: vi.fn(),
  canGoBackTo: () => false,
  goBackTo: vi.fn(),
  undone: null,
  bringBackUndone: vi.fn(),
}));
const song = vi.hoisted(() => ({ store: {} as unknown, projectGeneration: 0 }));

vi.mock("@/hooks/useComposerChat", () => ({ useComposerChat: () => ({ ...chat }) }));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({ ...song, dispatch: vi.fn() }),
}));
const agent = vi.hoisted(() => ({ availability: { status: "configured" } }));
vi.mock("@/hooks/useAgentAvailability", () => ({
  useAgentAvailability: () => ({ ...agent, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useComposerBusy", () => ({ useComposerBusy: () => false }));

import { audioEngine } from "@/lib/audio/audio-engine";
import type { ChatRequest } from "@/lib/agent/chat-request";
import { ChatPausedError } from "@/lib/agent/ipc-transport";
import { ChatPanel } from "./ChatPanel";

const noop = vi.fn();
const panel = (chatRequest?: ChatRequest) => (
  <ChatPanel
    audioTarget={null}
    chatRequest={chatRequest}
    // A new function each time, because the panel is memoized.
    onAudioTargetClear={() => undefined}
    onAudioInpaintTargetClear={noop}
    onAudioReferenceConditioningTargetClear={noop}
  />
);
const sent = () => chat.sendChatMessage.mock.calls.map(([text]) => text as string);
const upNext = () => screen.queryByRole("region", { name: "Up next" });

describe("messages written while the chat is busy", () => {
  let rerender: (ui: React.ReactNode) => void;
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  const box = () => screen.getByLabelText("Composer prompt");
  const write = (text: string) => user.type(box(), `${text}{Enter}`);
  /** Shows the panel again after the chat or the song changed, and waits for what follows. */
  const update = async (change: Partial<typeof chat>) => {
    Object.assign(chat, change);
    rerender(panel());
    await act(() => vi.advanceTimersByTimeAsync(1000));
  };
  const answer = () => update({ isBusy: false });

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.composer = mockComposerApi();
    Object.assign(chat, { messages: [], error: undefined, stoppedForMessage: undefined, isBusy: true, connection: "ok" });
    Object.assign(song, { store: createInitialStore(DEMO_PROJECT), projectGeneration: 0 });
    agent.availability = { status: "configured" };
    for (const mock of [chat.sendChatMessage, chat.stop, chat.clearError]) mock.mockReset();
    chat.sendChatMessage.mockImplementation(() => {
      chat.isBusy = true;
    });
    ({ rerender } = render(panel()));
  });
  afterEach(() => vi.useRealTimers());

  it("sends each with where the playhead was as it was written", async () => {
    const playhead = vi.spyOn(audioEngine, "getCurrentBeat").mockReturnValue(18);
    await write("add a crash here");
    playhead.mockReturnValue(40);
    await answer();
    expect(chat.sendChatMessage.mock.lastCall?.[3]).toBe(18);
    playhead.mockRestore();
  });

  it("still lists them, to remove one, when the user has to sign in first", async () => {
    await write("add drums");
    agent.availability = { status: "not-set-up" };
    await answer();
    expect(sent()).toEqual([]);
    expect(upNext()).toHaveTextContent("add drums");
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Remove message" }));
    agent.availability = { status: "configured" };
    await update({});
    expect(sent()).toEqual([]);
  });

  it("sends them one by one, each after the reply before it", async () => {
    await write("Add drums");
    await write("Add bass");
    expect(box()).toHaveValue("");
    expect(within(upNext()!).getAllByRole("listitem")).toHaveLength(2);
    expect(sent()).toEqual([]);

    await answer();
    expect(sent()).toEqual(["Add drums"]);
    await update({});
    expect(sent()).toEqual(["Add drums"]);
    await answer();
    expect(sent()).toEqual(["Add drums", "Add bass"]);
    expect(upNext()).toBeNull();
  });

  it("sends nothing in the short gap between two tools of a reply", async () => {
    await write("Add drums");
    chat.isBusy = false;
    rerender(panel());
    await act(() => vi.advanceTimersByTimeAsync(50));
    await update({ isBusy: true });
    expect(sent()).toEqual([]);
  });

  it("puts one back in the box, after what is typed there, or removes it", async () => {
    await write("Add drums");
    await write("Add bass");
    await user.type(box(), "Hey");
    await user.click(screen.getAllByRole("button", { name: "Edit message" })[0]);
    expect(box()).toHaveValue("Hey\nAdd drums");
    await user.click(screen.getByRole("button", { name: "Remove message" }));
    expect(upNext()).toBeNull();
    await answer();
    expect(sent()).toEqual([]);
  });

  it("keeps the clip that a message is about when it is edited", async () => {
    const clipId = DEMO_PROJECT.tracks.find(({ clips }) => clips.length > 0)!.clips[0]!.id;
    rerender(panel({ text: "Try another", clipId }));
    rerender(panel());
    await user.click(screen.getByRole("button", { name: "Edit message" }));
    await answer();
    await user.type(box(), ", softer{Enter}");
    expect(chat.sendChatMessage.mock.lastCall).toEqual([
      "Try another, softer",
      [expect.objectContaining({ clipId })],
      [],
      expect.any(Number),
      clipId,
    ]);

    await answer();
    await write("Add drums");
    expect(chat.sendChatMessage.mock.lastCall?.[4]).toBeUndefined();
  });

  it.each(["its chip is removed", "another song opens"])(
    "is about what is selected again once %s",
    async (change) => {
      const clipId = DEMO_PROJECT.tracks.find(({ clips }) => clips.length > 0)!.clips[0]!.id;
      const { store } = song as { store: ProjectStore };
      song.store = {
        ...store,
        committed: { ...store.committed, selection: { ...store.committed.selection, trackIds: [], clipIds: [], barRange: null } },
      };
      rerender(panel({ text: "Try another", clipId, isDraft: true }));
      expect(box()).toHaveValue("Try another");
      const chip = screen.getByRole("button", { name: /from context$/ });
      if (change === "another song opens") song.projectGeneration = 1;
      else await user.click(chip);
      await answer();
      expect(chip).not.toBeInTheDocument();
      await user.type(box(), "{Enter}");
      expect(chat.sendChatMessage.mock.lastCall?.[1]).toBeUndefined();
      expect(chat.sendChatMessage.mock.lastCall?.[4]).toBeUndefined();
    },
  );

  it("offers to go on with a reply that stopped for a message, once that is removed", async () => {
    const stopped = { isBusy: false, stoppedForMessage: new ChatPausedError("Stopped") };
    const messages = [{ id: "1", role: "user", parts: [{ type: "text", text: "Add drums" }] }] as typeof chat.messages;
    const proceed = () => screen.queryByRole("button", { name: "Continue" });
    await write("Only in the chorus");
    // Without a connection the message waits longer, so there is time to remove it.
    await update({ ...stopped, messages, connection: "offline" });
    expect(proceed()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Remove message" }));
    await update({ connection: "ok" });
    expect(sent()).toEqual([]);
    await user.click(proceed()!);
    expect(chat.resumeReply).toHaveBeenCalledOnce();

    await update({ isBusy: true, stoppedForMessage: undefined });
    await write("And quieter");
    await update(stopped);
    expect(sent()).toEqual(["And quieter"]);
  });

  it("waits for the user after Stop", async () => {
    await write("Add drums");
    await user.click(screen.getByRole("button", { name: "Stop generation" }));
    await answer();
    expect(sent()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Send now" }));
    expect(sent()).toEqual(["Add drums"]);
  });

  it("waits after a reply that failed, also once the error is dismissed", async () => {
    await write("Add drums");
    await update({ isBusy: false, error: new Error("No credits left") });
    expect(sent()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    await update({ error: undefined });
    expect(sent()).toEqual([]);
    expect(screen.getByRole("button", { name: "Send now" })).toBeEnabled();
  });

  it("goes on after the user sends something else", async () => {
    await write("Add drums");
    await user.click(screen.getByRole("button", { name: "Stop generation" }));
    await answer();
    await write("Louder");
    await update({});
    await answer();
    expect(sent()).toEqual(["Louder", "Add drums"]);
  });

  it("does not talk over a question about a Splice credit", async () => {
    await write("Add drums");
    const asking = {
      type: "tool-addSpliceSound",
      toolCallId: "call",
      state: "output-available",
      input: {},
      output: { status: "confirmation-required", message: "Uses 1 Splice credit." },
    };
    const reply = { id: "1", role: "assistant", parts: [asking] } as unknown as UIMessage;
    await update({ isBusy: false, messages: [reply] });
    expect(sent()).toEqual([]);
  });

  it("is about what was selected when it was written, if that still exists", async () => {
    const [first, second] = DEMO_PROJECT.tracks;
    const select = (trackIds: string[], tracks = DEMO_PROJECT.tracks) => {
      const selection = { ...DEMO_PROJECT.selection, barRange: null, clipIds: [], trackIds };
      song.store = createInitialStore({ ...DEMO_PROJECT, tracks, selection });
    };
    select([first.id, second.id]);
    await update({});
    await write("Quieter");
    select([], DEMO_PROJECT.tracks.slice(1));
    await answer();
    expect(chat.sendChatMessage.mock.lastCall?.[1]).toEqual([
      expect.objectContaining({ kind: "track", trackId: second.id }),
    ]);
  });

  it("is about the whole song when nothing was selected, whatever is selected later", async () => {
    const select = (trackIds: string[]) => {
      const selection = { ...DEMO_PROJECT.selection, barRange: null, clipIds: [], trackIds };
      song.store = createInitialStore({ ...DEMO_PROJECT, selection });
    };
    select([]);
    await update({});
    await write("Quieter");
    select([DEMO_PROJECT.tracks[0].id]);
    await answer();
    expect(chat.sendChatMessage.mock.lastCall?.[1]).toEqual([]);
  });

  it("lets nothing overtake them in the moment before the next one goes out", async () => {
    await write("Add drums");
    chat.isBusy = false;
    rerender(panel());
    await write("Louder");
    await update({});
    await answer();
    expect(sent()).toEqual(["Add drums", "Louder"]);
  });

  it("drops them when another song opens", async () => {
    await write("Add drums");
    song.projectGeneration = 1;
    await answer();
    expect(upNext()).toBeNull();
    expect(sent()).toEqual([]);
  });
});
