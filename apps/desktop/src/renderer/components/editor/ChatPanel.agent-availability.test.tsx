// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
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

describe("ChatPanel agent availability", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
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
      isRejecting: false,
      isComposerBusy: false,
      controlsDisabled: false,
    });
    mockUseAgentAvailability.mockReturnValue({
      availability: { status: "unconfigured", providerId: "gemini" },
      refresh: vi.fn(),
    });
  });

  it("disables send while the agent is loading", () => {
    mockUseAgentAvailability.mockReturnValue({
      availability: { status: "loading" },
      refresh: vi.fn(),
    });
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
    expect(
      screen.getByText("Checking chat settings…"),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Composer prompt" })).toHaveAttribute(
      "aria-describedby",
      "composer-agent-availability-message",
    );
  });

  it("disables send while the agent is unconfigured", () => {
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
    expect(
      screen.getByText(/Add your Gemini API key in Settings/i),
    ).toBeInTheDocument();
  });

  it("opens settings from the unconfigured banner", async () => {
    const onOpenSettings = vi.fn();
    const user = userEvent.setup();
    render(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
        onOpenSettings={onOpenSettings}
      />,
    );

    const banner = screen
      .getByText(/Add your Gemini API key in Settings/i)
      .closest('[role="status"]');
    expect(banner).not.toBeNull();
    await user.click(
      within(banner as HTMLElement).getByRole("button", { name: "Open Settings" }),
    );
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it("allows send when the agent is configured", async () => {
    mockUseAgentAvailability.mockReturnValue({
      availability: { status: "configured" },
      refresh: vi.fn(),
    });
    render(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "Composer prompt" })).toBeEnabled();
    });
  });
});
