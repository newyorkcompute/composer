// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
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
});
