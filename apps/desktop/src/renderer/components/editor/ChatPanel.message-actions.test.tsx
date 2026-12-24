// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";

const chat = vi.hoisted(() => ({
  messages: [] as unknown[],
  error: undefined as Error | undefined,
  isBusy: false,
  sendChatMessage: vi.fn(),
  retryLastTurn: vi.fn(),
  stop: vi.fn(),
  clearError: vi.fn(),
}));

vi.mock("@/hooks/useComposerChat", () => ({ useComposerChat: () => ({ ...chat }) }));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: createInitialStore(DEMO_PROJECT),
    dispatch: vi.fn(),
    projectGeneration: 0,
  }),
}));
vi.mock("@/hooks/useAgentAvailability", () => ({
  useAgentAvailability: () => ({ availability: { status: "configured" }, refresh: vi.fn() }),
}));
vi.mock("@/hooks/PreviewActionsProvider", () => ({
  usePreviewActions: () => ({ controlsDisabled: false }),
}));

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

function renderPanel() {
  const noop = vi.fn();
  render(
    <ChatPanel
      audioTarget={null}
      onAudioTargetClear={noop}
      onAudioInpaintTargetClear={noop}
      onAudioReferenceConditioningTargetClear={noop}
      onAudioStemSeparationTargetClear={noop}
    />,
  );
  return userEvent.setup();
}

const button = (name: string) => screen.queryByRole("button", { name });

describe("chat message actions", () => {
  beforeEach(() => {
    chat.messages = [words("1", "user", "Add drums"), words("2", "assistant", "Which **kind**?")];
    chat.error = undefined;
    chat.isBusy = false;
    chat.retryLastTurn.mockReset();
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

  it("offers retry once, beside the error, when a request failed", async () => {
    chat.messages = [chat.messages[0]];
    chat.error = new Error("The network is down");
    const user = renderPanel();
    const bar = screen.getByText("The network is down").parentElement!;
    await user.click(within(bar).getByRole("button", { name: "Retry" }));
    expect(chat.retryLastTurn).toHaveBeenCalledOnce();
  });
});
