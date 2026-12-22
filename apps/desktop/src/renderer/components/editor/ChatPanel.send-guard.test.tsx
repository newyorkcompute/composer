// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";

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

  it("blocks composer send while preview rejection is in flight", () => {
    render(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
      />,
    );

    expect(screen.getByRole("textbox", { name: "Composer prompt" })).toBeDisabled();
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
    const panel = (chatRequest: string | null) => (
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

    rerender(panel("Try again"));

    expect(sendChatMessage.mock.calls[0]).toContain("Try again");
    expect(input).toHaveValue("and then a");
  });

  it("waits to send Try again until an in-flight turn finishes", () => {
    const sendChatMessage = vi.fn();
    const onChatRequestHandled = vi.fn();
    let busy = true;
    mockUseComposerChat.mockImplementation(() => ({
      messages: [],
      error: undefined,
      isBusy: busy,
      sendChatMessage,
      stop: vi.fn(),
      clearError: vi.fn(),
    }));
    mockUsePreviewActions.mockImplementation(() => ({
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
      applyError: null,
      rejectError: null,
      clearActionErrors: vi.fn(),
      isRejecting: false,
      isComposerBusy: busy,
      controlsDisabled: busy,
    }));
    const panel = (chatRequest: string | null) => (
      <ChatPanel
        audioTarget={null}
        chatRequest={chatRequest}
        onChatRequestHandled={onChatRequestHandled}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
      />
    );
    const { rerender } = render(panel("Try again"));

    expect(sendChatMessage).not.toHaveBeenCalled();
    expect(onChatRequestHandled).not.toHaveBeenCalled();

    busy = false;
    rerender(panel("Try again"));

    expect(sendChatMessage.mock.calls[0]).toContain("Try again");
    expect(onChatRequestHandled).toHaveBeenCalledOnce();
  });
});
