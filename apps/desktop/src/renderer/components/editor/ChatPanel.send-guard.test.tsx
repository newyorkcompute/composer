// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NO_COST } from "../../../shared/session-cost";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import type { ChatRequest } from "@/lib/agent/chat-request";
import { mockComposerApi } from "../../../test/composer-api";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";

const mockUseComposerChat = vi.fn();
const mockUseProjectStore = vi.fn();
const mockUseComposerBusy = vi.fn();
const mockUseAgentAvailability = vi.fn();

vi.mock("@/hooks/useComposerChat", () => ({
  useComposerChat: (...args: unknown[]) => mockUseComposerChat(...args),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: (...args: unknown[]) => mockUseProjectStore(...args),
}));

vi.mock("@/hooks/useComposerBusy", () => ({
  useComposerBusy: () => mockUseComposerBusy(),
}));

vi.mock("@/hooks/useAgentAvailability", () => ({
  useAgentAvailability: (...args: unknown[]) => mockUseAgentAvailability(...args),
}));

vi.mock("./CompositionPlanEditorSessionHost", () => ({
  CompositionPlanEditorSessionHost: () => null,
}));

import { ChatPanel } from "./ChatPanel";

describe("ChatPanel send guard", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
    resetMusicProviderSelectionForTest();
    mockUseAgentAvailability.mockReturnValue({
      availability: { status: "configured" },
      refresh: vi.fn(),
    });
    mockUseComposerChat.mockReturnValue({
      messages: [],
      error: undefined,
      isBusy: false,
      cost: NO_COST,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
    });
    mockUseProjectStore.mockReturnValue({
      store: createInitialStore(DEMO_PROJECT),
      dispatch: vi.fn(),
      projectGeneration: 1,
    });
    mockUseComposerBusy.mockReturnValue(true);
  });

  it("lines up a message while another tool call works on the song", () => {
    render(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
      />,
    );

    const box = screen.getByRole("textbox", { name: "Composer prompt" });
    fireEvent.change(box, { target: { value: "Add drums" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box).toHaveValue("");
    expect(screen.getByRole("region", { name: "Up next" })).toHaveTextContent("Add drums");
    expect(mockUseComposerChat().sendChatMessage).not.toHaveBeenCalled();
  });

  it("keeps a half-typed message when Try another is clicked", async () => {
    const sendChatMessage = vi.fn();
    mockUseComposerChat.mockReturnValue({
      messages: [],
      error: undefined,
      isBusy: false,
      cost: NO_COST,
      sendChatMessage,
      stop: vi.fn(),
      clearError: vi.fn(),
    });
    mockUseComposerBusy.mockReturnValue(false);
    const clipId = DEMO_PROJECT.tracks.find(({ clips }) => clips.length > 0)!.clips[0]!.id;
    const panel = (chatRequest: ChatRequest | null) => (
      <ChatPanel
        audioTarget={null}
        chatRequest={chatRequest}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
      />
    );
    const { rerender } = render(panel(null));
    const input = screen.getByRole("textbox", { name: "Composer prompt" });
    fireEvent.change(input, { target: { value: "and then a" } });

    rerender(panel({ text: "Try another", clipId }));

    // About that clip, though nothing is selected.
    expect(sendChatMessage.mock.calls[0]).toEqual(
      expect.arrayContaining(["Try another", [expect.objectContaining({ clipId })]]),
    );
    expect(input).toHaveValue("and then a");
  });

  it("retries a request about one clip with that clip, not with what is selected", () => {
    const retryLastTurn = vi.fn();
    mockUseComposerChat.mockReturnValue({
      messages: [
        { id: "1", role: "user", parts: [{ type: "text", text: "Try another" }] },
        { id: "2", role: "assistant", parts: [{ type: "text", text: "Sorry" }] },
      ],
      error: undefined,
      isBusy: false,
      cost: NO_COST,
      canGoBackTo: () => false,
      sendChatMessage: vi.fn(),
      retryLastTurn,
      stop: vi.fn(),
      clearError: vi.fn(),
    });
    mockUseComposerBusy.mockReturnValue(false);
    const clipId = DEMO_PROJECT.tracks.find(({ clips }) => clips.length > 0)!.clips[0]!.id;
    render(
      <ChatPanel
        audioTarget={null}
        chatRequest={{ text: "Try another", clipId }}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    const refs = [expect.objectContaining({ clipId })];
    expect(retryLastTurn).toHaveBeenCalledExactlyOnceWith(refs);
    // An automatic retry compares with this, to see that the request is still the same.
    expect(mockUseComposerChat).toHaveBeenLastCalledWith(expect.objectContaining({ contextRefs: refs }));
  });

  it("leaves a draft in the box for the user to finish", () => {
    const sendChatMessage = vi.fn();
    mockUseComposerChat.mockReturnValue({
      ...mockUseComposerChat(),
      cost: NO_COST,
      sendChatMessage,
    });
    mockUseComposerBusy.mockReturnValue(false);
    render(
      <ChatPanel
        audioTarget={null}
        chatRequest={{ text: "To bar 3, add a layer of ", isDraft: true }}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
      />,
    );
    const input = screen.getByRole("textbox", { name: "Composer prompt" });
    expect(input).toHaveValue("To bar 3, add a layer of ");
    expect(input).toHaveFocus();
    expect(sendChatMessage).not.toHaveBeenCalled();
  });
});
