// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mockComposerApi } from "../../../test/composer-api";
import { DEMO_PROJECT } from "@composer/song/demo";
import { connectSplice } from "@/hooks/splice-connection";
import type { ChatConnection } from "@/hooks/useConnectionRetry";
import { createInitialStore } from "@composer/song/store";

const chat = vi.hoisted(() => ({
  messages: [] as unknown[],
  earlierMessages: [] as unknown[],
  chatEndIds: new Set<string>(),
  startFresh: vi.fn(),
  undoFreshStart: vi.fn(),
  error: undefined as Error | undefined,
  isBusy: false,
  isSongBusy: false,
  cost: { chatUsd: 0, musicUsd: 0, hasUnpriced: false },
  sendChatMessage: vi.fn(),
  retryLastTurn: vi.fn(),
  isLastOutside: false,
  hasOutsideMessages: false,
  trustOutsideMessages: vi.fn(),
  resumeReply: vi.fn(),
  connection: "ok" as ChatConnection,
  stop: vi.fn(),
  clearError: vi.fn(),
  canGoBackTo: (id: string) => id === "1",
  goBackTo: vi.fn(),
  trackRestores: vi.fn(),
  restoreTrack: vi.fn(),
  undone: null as unknown,
  bringBackUndone: vi.fn(),
}));

vi.mock("@/hooks/useComposerChat", () => ({ useComposerChat: () => ({ ...chat }) }));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: createInitialStore(DEMO_PROJECT),
    dispatch: vi.fn(),
    projectGeneration: 0,
  }),
}));
const agent = vi.hoisted(() => ({ availability: { status: "configured" } }));
vi.mock("@/hooks/useAgentAvailability", () => ({
  useAgentAvailability: () => ({ ...agent, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useComposerBusy", () => ({ useComposerBusy: () => chat.isSongBusy }));

import { ChatPanel } from "./ChatPanel";

const words = (id: string, role: "user" | "assistant", text: string) =>
  ({ id, role, parts: [{ type: "text", text }] }) as UIMessage;

const mixStep = {
  type: "tool-mixTracks",
  toolCallId: "call",
  state: "output-available",
  input: {},
  output: { ok: true },
};

const changedSong = (id: string): UIMessage =>
  ({
    id,
    role: "assistant",
    parts: [{ ...mixStep, output: { ok: true, changes: ["Turned down “Drums”"] } }],
  }) as UIMessage;

function renderPanel() {
  render(panel());
  return userEvent.setup();
}

function panel() {
  const noop = vi.fn();
  return (
    <ChatPanel
      audioTarget={null}
      onAudioTargetClear={noop}
      onAudioInpaintTargetClear={noop}
      onAudioReferenceConditioningTargetClear={noop}
    />
  );
}

const button = (name: string) => screen.queryByRole("button", { name });

describe("chat message actions", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
    chat.messages = [words("1", "user", "Add drums"), words("2", "assistant", "Which **kind**?")];
    agent.availability = { status: "configured" };
    chat.earlierMessages = [];
    chat.chatEndIds = new Set();
    chat.startFresh.mockReset();
    chat.undoFreshStart.mockReset();
    chat.error = undefined;
    chat.isBusy = false;
    chat.isSongBusy = false;
    chat.undone = null;
    chat.retryLastTurn.mockReset();
    chat.isLastOutside = false;
    chat.hasOutsideMessages = false;
    chat.resumeReply.mockReset();
    chat.connection = "ok";
  });

  it("offers to let the assistant read messages that came with the song, and not to retry them", async () => {
    chat.isLastOutside = true;
    chat.hasOutsideMessages = true;
    const user = renderPanel();
    expect(button("Retry")).toBeNull();
    await user.click(button("Let It Read Them")!);
    expect(chat.trustOutsideMessages).toHaveBeenCalledOnce();
  });

  it("starts fresh and keeps what is typed", async () => {
    const user = renderPanel();
    const box = screen.getByLabelText("Composer prompt");
    await user.type(box, "Hey");
    await user.click(button("Start fresh")!);
    expect(chat.startFresh).toHaveBeenCalledOnce();
    expect(box).toHaveValue("Hey");
    expect(box).toHaveFocus();
  });

  it("can't start fresh while a reply comes in, or twice in a row", async () => {
    chat.isBusy = true;
    const { rerender } = render(panel());
    await userEvent.click(button("Start fresh")!);
    expect(chat.startFresh).not.toHaveBeenCalled();
    Object.assign(chat, { isBusy: false, messages: [], earlierMessages: chat.messages, chatEndIds: new Set(["2"]) });
    rerender(panel());
    expect(button("Start fresh")).toBeNull();
  });

  it("keeps earlier messages in view above a fresh start, which can be taken back", async () => {
    chat.earlierMessages = chat.messages;
    chat.chatEndIds = new Set(["2"]);
    chat.messages = [];
    const user = renderPanel();
    expect(screen.getByRole("log")).toHaveTextContent(/Add drums.*Fresh start.*What’s next/);
    await user.click(button("Use them again")!);
    expect(chat.undoFreshStart).toHaveBeenCalledOnce();
  });

  it("can still take back a fresh start after something was sent, but only the last one", () => {
    chat.earlierMessages = [...chat.messages, words("3", "user", "Add bass")];
    chat.chatEndIds = new Set(["2", "3"]);
    chat.messages = [words("4", "user", "Add keys")];
    renderPanel();
    expect(screen.getByRole("log")).toHaveTextContent(
      /Add drums.*Fresh start.*Add bass.*Fresh start.*Use them again.*Add keys/,
    );
    expect(screen.getAllByRole("button", { name: "Use them again" })).toHaveLength(1);
    expect(screen.queryByText("What’s next?")).toBeNull();
  });

  it("shows what going back took out below a fresh start", () => {
    chat.earlierMessages = chat.messages;
    chat.chatEndIds = new Set(["2"]);
    chat.messages = [];
    chat.undone = { messages: [words("3", "user", "Add bass")], changes: [] };
    renderPanel();
    expect(button("Bring it all back")).toBeVisible();
    expect(button("Use them again")).toBeVisible();
    expect(screen.queryByText("What’s next?")).toBeNull();
  });

  it("suggests nothing below a fresh start when the user has to sign in first", () => {
    agent.availability = { status: "not-set-up" };
    chat.earlierMessages = chat.messages;
    chat.chatEndIds = new Set(["2"]);
    chat.messages = [];
    renderPanel();
    expect(screen.getByText("Add drums")).toBeVisible();
    expect(screen.queryByText("What’s next?")).toBeNull();
  });

  it("copies a message as it was written", async () => {
    const user = renderPanel();
    const [, copyReply] = screen.getAllByRole("button", { name: "Copy" });
    await user.click(copyReply);
    expect(await navigator.clipboard.readText()).toBe("Which **kind**?");
    expect(button("Copied")).toBeVisible();
  });

  it("puts an earlier request back in the box, after what is typed there", async () => {
    const user = renderPanel();
    const box = screen.getByLabelText("Composer prompt");
    await user.type(box, "Hey");
    await user.click(button("Edit")!);
    await user.click(button("Edit")!);
    expect(box).toHaveValue("Hey\nAdd drums");
    expect(box).toHaveFocus();
  });

  it("retries the last reply", async () => {
    const user = renderPanel();
    await user.click(button("Retry")!);
    expect(chat.retryLastTurn).toHaveBeenCalledOnce();
  });

  it("offers no retry once the song changed", () => {
    chat.messages = [chat.messages[0], { id: "2", role: "assistant", parts: [mixStep] }];
    renderPanel();
    expect(button("Retry")).toBeNull();
  });

  it("offers to go on, beside the error, when a request failed after changing the song", async () => {
    chat.messages = [chat.messages[0], { id: "2", role: "assistant", parts: [mixStep] }];
    chat.error = new Error("The network is down");
    const user = renderPanel();
    const bar = screen.getByText("The network is down").parentElement!;
    await user.click(within(bar).getByRole("button", { name: "Retry" }));
    expect(chat.resumeReply).toHaveBeenCalledOnce();
    expect(chat.retryLastTurn).not.toHaveBeenCalled();
  });

  it("shows a quiet note, not an error, while a reply waits for the network", async () => {
    chat.error = new Error("The network is down");
    chat.connection = "waiting";
    const user = renderPanel();
    expect(screen.getByText(/Composer will answer when you’re back/)).toBeVisible();
    expect(screen.queryByText("The network is down")).toBeNull();
    await user.click(button("Cancel")!);
    expect(chat.clearError).toHaveBeenCalledOnce();
  });

  it("keeps the box usable while offline", async () => {
    chat.connection = "offline";
    const user = renderPanel();
    expect(screen.getByText(/keep working on your song/)).toBeVisible();
    await user.type(screen.getByLabelText("Composer prompt"), "Hey");
    expect(screen.getByLabelText("Composer prompt")).toHaveValue("Hey");
  });

  it("offers a way back only from a request that changed the song", () => {
    const { rerender } = render(panel());
    expect(button("Go back to before this")).toBeNull();
    chat.messages = [chat.messages[0], changedSong("2")];
    rerender(panel());
    expect(button("Go back to before this")).toBeEnabled();
  });

  it("goes back to before a request and puts its words in the box", async () => {
    chat.messages = [chat.messages[0], changedSong("2")];
    chat.goBackTo.mockResolvedValue(true);
    const user = renderPanel();
    await user.click(button("Go back to before this")!);
    expect(chat.goBackTo).toHaveBeenCalledExactlyOnceWith("1");
    expect(screen.getByLabelText("Composer prompt")).toHaveValue("Add drums");
  });

  it("leaves the box empty when going back failed", async () => {
    chat.messages = [chat.messages[0], changedSong("2")];
    chat.goBackTo.mockResolvedValue(false);
    const user = renderPanel();
    await user.click(button("Go back to before this")!);
    expect(screen.getByLabelText("Composer prompt")).toHaveValue("");
  });

  it("says yes to a Splice credit with one click, and keeps what is typed", async () => {
    const asking = {
      ...mixStep,
      type: "tool-addSpliceSound",
      output: { status: "confirmation-required", message: "Uses 1 Splice credit." },
    };
    chat.messages = [chat.messages[0], { id: "2", role: "assistant", parts: [asking] }];
    const user = renderPanel();
    const box = screen.getByLabelText("Composer prompt");
    await user.type(box, "Then drums");
    await user.click(button("Yes, go ahead")!);
    expect(chat.sendChatMessage.mock.lastCall?.[0]).toBe("Yes, go ahead");
    expect(box).toHaveValue("Then drums");
  });

  describe("when Splice is not connected", () => {
    const searchStep = {
      ...mixStep,
      type: "tool-searchSplice",
      output: { status: "splice-not-connected", message: "Splice is not connected." },
    };
    const splice = () => vi.mocked(window.composer.splice);
    beforeEach(() => {
      chat.sendChatMessage.mockReset();
      chat.messages = [chat.messages[0], { id: "2", role: "assistant", parts: [searchStep, mixStep] }];
    });

    it("connects from the chat, then goes on, and keeps what is typed meanwhile", async () => {
      const signIn = Promise.withResolvers<{ connected: boolean }>();
      splice().connect.mockReturnValue(signIn.promise);
      const user = renderPanel();
      await user.click(await screen.findByRole("button", { name: "Connect Splice" }));
      expect(screen.getByText(/Finish signing in to Splice in your browser/)).toBeVisible();
      const box = screen.getByLabelText("Composer prompt");
      await user.type(box, "Then bass");
      expect(chat.sendChatMessage).not.toHaveBeenCalled();
      signIn.resolve({ connected: true });
      await waitFor(() => expect(chat.sendChatMessage).toHaveBeenCalledOnce());
      expect(chat.sendChatMessage.mock.lastCall?.[0]).toBe("Splice is connected, go on");
      expect(box).toHaveValue("Then bass");
    });

    it("says why it could not connect, and lets the user try again", async () => {
      splice().connect.mockRejectedValue(new Error("Splice did not sign you in."));
      const user = renderPanel();
      await user.click(await screen.findByRole("button", { name: "Connect Splice" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Splice did not sign you in.");
      expect(button("Connect Splice")).toBeEnabled();
      expect(chat.sendChatMessage).not.toHaveBeenCalled();
    });

    it("shows no error after the user cancels", async () => {
      const signIn = Promise.withResolvers<{ connected: boolean }>();
      splice().connect.mockReturnValue(signIn.promise);
      splice().cancelConnect.mockImplementation(async () => signIn.reject(new Error("Cancelled")));
      const user = renderPanel();
      await user.click(await screen.findByRole("button", { name: "Connect Splice" }));
      await user.click(button("Cancel")!);
      expect(await screen.findByRole("button", { name: "Connect Splice" })).toBeVisible();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("waits for a click when the sign-in failed here and then worked in the Splice tab", async () => {
      splice().connect.mockRejectedValueOnce(new Error("Splice did not sign you in."));
      const user = renderPanel();
      await user.click(await screen.findByRole("button", { name: "Connect Splice" }));
      await screen.findByRole("alert");
      splice().connect.mockResolvedValueOnce({ connected: true });
      await act(async () => void (await connectSplice()));
      expect(button("Continue")).toBeVisible();
      expect(chat.sendChatMessage).not.toHaveBeenCalled();
    });

    it("goes on only once nothing else changes the song", async () => {
      const signIn = Promise.withResolvers<{ connected: boolean }>();
      splice().connect.mockReturnValue(signIn.promise);
      const user = userEvent.setup();
      const { rerender } = render(panel());
      await user.click(await screen.findByRole("button", { name: "Connect Splice" }));
      chat.isSongBusy = true;
      rerender(panel());
      signIn.resolve({ connected: true });
      await waitFor(() => expect(screen.queryByRole("region", { name: "Connect Splice" })).toBeNull());
      expect(chat.sendChatMessage).not.toHaveBeenCalled();
      chat.isSongBusy = false;
      rerender(panel());
      expect(chat.sendChatMessage).toHaveBeenCalledOnce();
    });

    it("waits for a click when Splice was connected somewhere else", async () => {
      splice().status.mockResolvedValue({ connected: true });
      const user = renderPanel();
      const goOn = await screen.findByRole("button", { name: "Continue" });
      expect(chat.sendChatMessage).not.toHaveBeenCalled();
      await user.click(goOn);
      expect(chat.sendChatMessage).toHaveBeenCalledOnce();
    });
  });

  it("has nothing to approve after a step that worked", () => {
    chat.messages = [chat.messages[0], { id: "2", role: "assistant", parts: [mixStep] }];
    renderPanel();
    expect(button("Yes, go ahead")).toBeNull();
  });

  it("offers no way back while a reply is on its way", () => {
    chat.messages = [chat.messages[0], changedSong("2")];
    chat.isBusy = true;
    renderPanel();
    expect(button("Go back to before this")).toBeDisabled();
  });

  it("shows what going back took out, and brings it back", async () => {
    chat.undone = { messages: chat.messages, changes: ["Removed track “Drums”"] };
    chat.messages = [];
    const user = renderPanel();
    const card = within(screen.getByRole("region", { name: "Undone requests" }));
    expect(card.getByText("You went back to before “Add drums”")).toBeVisible();
    expect(card.getByText("Removed track “Drums”")).toBeVisible();
    await user.click(card.getByRole("button", { name: "Show 1 undone request" }));
    expect(card.getByRole("listitem")).toHaveTextContent("Add drums");
    await user.click(card.getByRole("button", { name: "Bring it all back" }));
    expect(chat.bringBackUndone).toHaveBeenCalledOnce();
  });

  describe("restoring one track", () => {
    const changedDrums = (id: string) =>
      ({
        id,
        role: "assistant",
        parts: [{ ...mixStep, output: { trackEdits: [{ id: "drums", kind: "edited", state: "x" }] } }],
      }) as UIMessage;

    beforeEach(() => {
      chat.messages = [words("1", "user", "Louder"), changedDrums("2")];
      chat.restoreTrack.mockReset().mockResolvedValue(true);
      chat.trackRestores.mockReset().mockResolvedValue([
        { trackId: "drums", name: "Drums", canRestore: true },
        { trackId: "bass", name: "Bass", canRestore: false, note: "Locked. Unlock it first." },
      ]);
    });

    it("lists the tracks of a reply, with the reason where one can't go back", async () => {
      const user = renderPanel();
      await user.click(button("Restore a track")!);
      expect(await screen.findByRole("menuitem", { name: /^Bass Locked/ })).toHaveAttribute("aria-disabled", "true");
      await user.click(screen.getByRole("menuitem", { name: "Drums" }));
      expect(chat.restoreTrack).toHaveBeenCalledExactlyOnceWith("1", "drums");
    });

    it.each([
      { found: null, says: "That version of the song is missing." },
      { found: [], says: "Nothing left to restore" },
    ])("says “$says”", async ({ found, says }) => {
      chat.trackRestores.mockResolvedValue(found);
      const user = renderPanel();
      await user.click(button("Restore a track")!);
      expect(await screen.findByRole("menuitem", { name: says })).toHaveAttribute("aria-disabled", "true");
    });

    it("is not there without a saved song or a changed track, and waits while the song is worked on", () => {
      chat.messages = [words("3", "user", "Louder"), changedDrums("4"), words("1", "user", "Hi"), changedSong("5")];
      const { rerender } = render(panel());
      expect(button("Restore a track")).toBeNull();
      chat.messages = [words("1", "user", "Louder"), changedDrums("2")];
      chat.isSongBusy = true;
      rerender(panel());
      expect(button("Restore a track")).toBeDisabled();
    });
  });
});
