// @vitest-environment jsdom
import "../../../test/setup-react";
import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NO_COST } from "../../../shared/session-cost";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { compositionPlanSchema } from "@composer/song/composition-plan";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { mockComposerApi } from "../../../test/composer-api";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";

const mockUseComposerChat = vi.fn();
const mockUseProjectStore = vi.fn();
const mockUseAgentAvailability = vi.fn();

vi.mock("@/hooks/useComposerChat", () => ({
  useComposerChat: (...args: unknown[]) => mockUseComposerChat(...args),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: (...args: unknown[]) => mockUseProjectStore(...args),
}));

vi.mock("@/hooks/useAgentAvailability", () => ({
  useAgentAvailability: (...args: unknown[]) => mockUseAgentAvailability(...args),
}));

vi.mock("@/hooks/useComposerBusy", () => ({ useComposerBusy: () => false }));

vi.mock("./CompositionPlanEditorSessionHost", () => ({
  CompositionPlanEditorSessionHost: ({
    onClose,
    onUseLatestChatDraft,
    canUseLatestChatDraft,
  }: {
    onClose: () => void;
    onUseLatestChatDraft?: () => void;
    canUseLatestChatDraft?: boolean;
  }) => (
    <div>
      <div>Plan editor mounted</div>
      {canUseLatestChatDraft && onUseLatestChatDraft ? (
        <button type="button" onClick={onUseLatestChatDraft}>
          Use latest chat draft
        </button>
      ) : null}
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

function validDraftMessage(toolCallId: string): UIMessage {
  return {
    id: "m-valid",
    role: "assistant",
    parts: [
      {
        type: "tool-draftCompositionPlan",
        toolCallId,
        state: "output-available",
        input: {},
        output: { plan: validPlan() },
      },
    ],
  } as unknown as UIMessage;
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

function unsupportedClipPlan() {
  return compositionPlanSchema.parse({
    chunks: [
      {
        kind: "audioReference",
        songId: "song-clip",
        rangeMs: { startMs: 0, endMs: 5000 },
      },
    ],
  });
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
      {...props}
    />,
  );
}

describe("ChatPanel plan editor lifecycle", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
    resetMusicProviderSelectionForTest();
    mockUseAgentAvailability.mockReturnValue({
      availability: { status: "configured" },
      refresh: vi.fn(),
    });
    mockUseComposerChat.mockReturnValue({
      messages: [],
      earlierMessages: [],
      chatEndIds: new Set(),
      error: undefined,
      isBusy: false,
      cost: NO_COST,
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
        planOpenRequest={null}
        onPlanOpenRequestHandled={handled}
      />,
    );

    expect(screen.queryByText("Plan editor mounted")).not.toBeInTheDocument();
    expect(handled).toHaveBeenCalledOnce();
  });

  it("surfaces unsupported chat drafts with a dismiss action", async () => {
    const user = userEvent.setup();
    mockUseComposerChat.mockReturnValue({
      messages: [unsupportedDraftMessage("call-1")],
      earlierMessages: [],
      chatEndIds: new Set(),
      error: undefined,
      isBusy: false,
      cost: NO_COST,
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
    expect(
      screen.getByRole("button", { name: "Dismiss" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByText(/audio-reference section/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open composition plan" }),
    ).toBeInTheDocument();
  });

  it("preserves a clip session when Use latest hits an unsupported draft", async () => {
    const user = userEvent.setup();
    const handled = vi.fn();
    const clipPlan = validPlan();

    mockUseComposerChat.mockReturnValue({
      messages: [unsupportedDraftMessage("call-2")],
      earlierMessages: [],
      chatEndIds: new Set(),
      error: undefined,
      isBusy: false,
      cost: NO_COST,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
    });

    renderChatPanel({
      planOpenRequest: { clipId: "clip-1", plan: clipPlan },
      onPlanOpenRequestHandled: handled,
    });

    await user.click(
      screen.getByRole("button", { name: "Use latest chat draft" }),
    );

    expect(screen.getByText("Plan editor mounted")).toBeInTheDocument();
    expect(screen.getByText(/audio-reference section/i)).toBeInTheDocument();
    expect(handled).toHaveBeenCalledOnce();
  });

  it("clears a chat session when an unsupported clip-open request arrives", async () => {
    const user = userEvent.setup();
    const handled = vi.fn();

    mockUseComposerChat.mockReturnValue({
      messages: [validDraftMessage("call-1")],
      earlierMessages: [],
      chatEndIds: new Set(),
      error: undefined,
      isBusy: false,
      cost: NO_COST,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
    });

    const { rerender } = renderChatPanel({
      planOpenRequest: null,
      onPlanOpenRequestHandled: handled,
    });

    await user.click(
      screen.getByRole("button", { name: "Open composition plan" }),
    );

    expect(screen.getByText("Plan editor mounted")).toBeInTheDocument();

    rerender(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
        planOpenRequest={{ clipId: "clip-2", plan: unsupportedClipPlan() }}
        onPlanOpenRequestHandled={handled}
      />,
    );

    expect(screen.queryByText("Plan editor mounted")).not.toBeInTheDocument();
    expect(screen.getByText(/audio-reference section/i)).toBeInTheDocument();
    expect(handled).toHaveBeenCalledOnce();
  });

  it("clears an active clip session when a different unsupported clip-open request arrives", () => {
    const handled = vi.fn();
    const firstClipPlan = validPlan();

    const { rerender } = renderChatPanel({
      planOpenRequest: { clipId: "clip-1", plan: firstClipPlan },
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
        planOpenRequest={{ clipId: "clip-2", plan: unsupportedClipPlan() }}
        onPlanOpenRequestHandled={handled}
      />,
    );

    expect(screen.queryByText("Plan editor mounted")).not.toBeInTheDocument();
    expect(screen.getByText(/audio-reference section/i)).toBeInTheDocument();
    expect(handled).toHaveBeenCalledTimes(2);
  });

  it("opens a newer valid draft after an unsupported attempt", async () => {
    const user = userEvent.setup();
    mockUseComposerChat.mockReturnValue({
      messages: [unsupportedDraftMessage("call-1")],
      earlierMessages: [],
      chatEndIds: new Set(),
      error: undefined,
      isBusy: false,
      cost: NO_COST,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
    });

    const { rerender } = renderChatPanel();

    await user.click(
      screen.getByRole("button", { name: "Open composition plan" }),
    );
    expect(screen.getByText(/audio-reference section/i)).toBeInTheDocument();

    mockUseComposerChat.mockReturnValue({
      earlierMessages: [],
      chatEndIds: new Set(),
      messages: [
        unsupportedDraftMessage("call-1"),
        validDraftMessage("call-2"),
      ],
      error: undefined,
      isBusy: false,
      cost: NO_COST,
      sendChatMessage: vi.fn(),
      stop: vi.fn(),
      clearError: vi.fn(),
      applyPreview: vi.fn(),
      rejectPreview: vi.fn(),
    });

    rerender(
      <ChatPanel
        audioTarget={null}
        onAudioTargetClear={vi.fn()}
        onAudioInpaintTargetClear={vi.fn()}
        onAudioReferenceConditioningTargetClear={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Open composition plan" }),
    );

    expect(screen.getByText("Plan editor mounted")).toBeInTheDocument();
    expect(screen.queryByText(/audio-reference section/i)).not.toBeInTheDocument();
  });

  it("consumes unsupported clip requests immediately and allows dismissal", async () => {
    const user = userEvent.setup();
    const handled = vi.fn();

    renderChatPanel({
      planOpenRequest: { clipId: "clip-1", plan: unsupportedClipPlan() },
      onPlanOpenRequestHandled: handled,
    });

    expect(handled).toHaveBeenCalledOnce();
    expect(screen.queryByText("Plan editor mounted")).not.toBeInTheDocument();
    expect(screen.getByText(/audio-reference section/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByText(/audio-reference section/i)).not.toBeInTheDocument();
  });
});
