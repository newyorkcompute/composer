// @vitest-environment jsdom
import "../../../test/setup-react";
import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { compositionPlanSchema } from "@composer/desktop/shared/music-generation-schema";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";

const mockUseComposerChat = vi.fn();
const mockUseProjectStore = vi.fn();

vi.mock("@/hooks/useComposerChat", () => ({
  useComposerChat: (...args: unknown[]) => mockUseComposerChat(...args),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: (...args: unknown[]) => mockUseProjectStore(...args),
}));

vi.mock("./CompositionPlanEditorSessionHost", () => ({
  CompositionPlanEditorSessionHost: ({
    onClose,
  }: {
    onClose: () => void;
  }) => (
    <div>
      <div>Plan editor mounted</div>
      <button type="button" onClick={onClose}>
        Close plan editor
      </button>
    </div>
  ),
}));

import { ChatPanel } from "./ChatPanel";

function validPlan() {
  return createGenerationCompositionPlan([
    {
      text: "[Intro]",
      durationMs: 5000,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    },
  ]);
}

function unsupportedDraftMessage(toolCallId: string): UIMessage {
  const plan = compositionPlanSchema.parse({
    chunks: [
      {
        kind: "audioReference",
        songId: "song-1",
        rangeMs: { startMs: 0, endMs: 5000 },
      },
    ],
  });
  return {
    id: "m1",
    role: "assistant",
    parts: [
      {
        type: "tool-draftCompositionPlan",
        toolCallId,
        state: "output-available",
        input: {},
        output: { plan },
      },
    ],
  } as unknown as UIMessage;
}

function renderChatPanel(
  props: Partial<ComponentProps<typeof ChatPanel>> = {},
) {
  return render(
    <ChatPanel
      audioTarget={null}
      onAudioTargetClear={vi.fn()}
      onAudioInpaintTargetClear={vi.fn()}
      onAudioReferenceConditioningTargetClear={vi.fn()}
      onAudioStemSeparationTargetClear={vi.fn()}
      {...props}
    />,
  );
}

describe("ChatPanel plan editor lifecycle", () => {
  beforeEach(() => {
    mockUseComposerChat.mockReturnValue({
      messages: [],
      error: undefined,
      isBusy: false,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
    });
    mockUseProjectStore.mockReturnValue({
      store: createInitialStore(DEMO_PROJECT),
      dispatch: vi.fn(),
      projectGeneration: 0,
    });
  });

  it("consumes clip plan open requests immediately after mounting", () => {
    const handled = vi.fn();
    const plan = validPlan();

    const { rerender } = renderChatPanel({
      planOpenRequest: { clipId: "clip-1", plan },
      onPlanOpenRequestHandled: handled,
    });

    expect(screen.getByText("Plan editor mounted")).toBeInTheDocument();
    expect(handled).toHaveBeenCalledOnce();

    rerender(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
        planOpenRequest={null}
        onPlanOpenRequestHandled={handled}
      />,
    );

    expect(screen.getByText("Plan editor mounted")).toBeInTheDocument();
  });

  it("clears mounted source on close without re-handling the request", async () => {
    const user = userEvent.setup();
    const handled = vi.fn();
    const plan = validPlan();

    renderChatPanel({
      planOpenRequest: { clipId: "clip-1", plan },
      onPlanOpenRequestHandled: handled,
    });

    await user.click(screen.getByRole("button", { name: "Close plan editor" }));

    expect(screen.queryByText("Plan editor mounted")).not.toBeInTheDocument();
    expect(handled).toHaveBeenCalledOnce();
  });

  it("clears mounted source on project reset without reopening", () => {
    const handled = vi.fn();
    const plan = validPlan();

    const { rerender } = renderChatPanel({
      planOpenRequest: { clipId: "clip-1", plan },
      onPlanOpenRequestHandled: handled,
    });

    expect(handled).toHaveBeenCalledOnce();

    mockUseProjectStore.mockReturnValue({
      store: createInitialStore({ ...DEMO_PROJECT, id: "other-project" }),
      dispatch: vi.fn(),
      projectGeneration: 1,
    });

    rerender(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        onAudioStemSeparationTargetClear={vi.fn()}
        planOpenRequest={null}
        onPlanOpenRequestHandled={handled}
      />,
    );

    expect(screen.queryByText("Plan editor mounted")).not.toBeInTheDocument();
    expect(handled).toHaveBeenCalledOnce();
  });

  it("surfaces unsupported chat drafts instead of silently no-oping", async () => {
    const user = userEvent.setup();
    mockUseComposerChat.mockReturnValue({
      messages: [unsupportedDraftMessage("call-1")],
      error: undefined,
      isBusy: false,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
    });

    renderChatPanel();

    await user.click(
      screen.getByRole("button", { name: "Open composition plan" }),
    );

    expect(screen.queryByText("Plan editor mounted")).not.toBeInTheDocument();
    expect(screen.getByText(/audio-reference section/i)).toBeInTheDocument();
  });
});
