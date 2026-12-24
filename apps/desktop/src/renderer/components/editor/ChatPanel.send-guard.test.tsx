// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { TRY_AGAIN_REQUEST, type ChatRequest } from "@/lib/agent/chat-request";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";

const mockUseComposerChat = vi.fn();
const mockUseProjectStore = vi.fn();
const mockUsePreviewActions = vi.fn();
const mockUseAgentAvailability = vi.fn();

vi.mock("@/hooks/useComposerChat", () => ({
  useComposerChat: (...args: unknown[]) => mockUseComposerChat(...args),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: (...args: unknown[]) => mockUseProjectStore(...args),
}));

vi.mock("@/hooks/PreviewActionsProvider", () => ({
  usePreviewActions: (...args: unknown[]) => mockUsePreviewActions(...args),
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
    resetMusicProviderSelectionForTest();
    mockUseAgentAvailability.mockReturnValue({
      availability: { status: "configured" },
      refresh: vi.fn(),
    });
    mockUseComposerChat.mockReturnValue({
      messages: [],
      error: undefined,
      isBusy: false,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
    });
    mockUseProjectStore.mockReturnValue({
      store: createInitialStore(DEMO_PROJECT),
      dispatch: vi.fn(),
      projectGeneration: 1,
    });
    mockUsePreviewActions.mockReturnValue({
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
      applyError: null,
      rejectError: null,
      clearActionErrors: vi.fn(),
      isRejecting: true,
      isComposerBusy: false,
      controlsDisabled: true,
    });
  });

  it("blocks sending, but not writing, while preview rejection is in flight", () => {
    render(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
      />,
    );

    const box = screen.getByRole("textbox", { name: "Composer prompt" });
    fireEvent.change(box, { target: { value: "Add drums" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box).toHaveValue("Add drums");
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
  });

  it("keeps a half-typed message when Try again is clicked", async () => {
    const sendChatMessage = vi.fn();
    mockUseComposerChat.mockReturnValue({
      messages: [],
      error: undefined,
      isBusy: false,
      sendChatMessage,
      stop: vi.fn(),
      clearError: vi.fn(),
    });
    mockUsePreviewActions.mockReturnValue({
      ...mockUsePreviewActions(),
      isRejecting: false,
      controlsDisabled: false,
    });
    const panel = (chatRequest: ChatRequest | null) => (
      <ChatPanel
        audioTarget={null}
        chatRequest={chatRequest}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
      />
    );
    const { rerender } = render(panel(null));
    const input = screen.getByRole("textbox", { name: "Composer prompt" });
    fireEvent.change(input, { target: { value: "and then a" } });

    rerender(panel(TRY_AGAIN_REQUEST));

    expect(sendChatMessage.mock.calls[0]).toContain("Try again");
    expect(input).toHaveValue("and then a");
  });

  it("leaves a draft in the box for the user to finish", () => {
    const sendChatMessage = vi.fn();
    mockUseComposerChat.mockReturnValue({
      ...mockUseComposerChat(),
      sendChatMessage,
    });
    mockUsePreviewActions.mockReturnValue({
      ...mockUsePreviewActions(),
      isRejecting: false,
      controlsDisabled: false,
    });
    render(
      <ChatPanel
        audioTarget={null}
        chatRequest={{ text: "To bar 3, add a layer of ", isDraft: true }}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
      />,
    );
    const input = screen.getByRole("textbox", { name: "Composer prompt" });
    expect(input).toHaveValue("To bar 3, add a layer of ");
    expect(input).toHaveFocus();
    expect(sendChatMessage).not.toHaveBeenCalled();
  });
});
