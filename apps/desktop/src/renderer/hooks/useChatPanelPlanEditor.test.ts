// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  compositionPlanSchema,
  createGenerationCompositionPlan,
} from "@composer/desktop/shared/music-generation-schema";
import { resetCompositionPlanEditorIdsForTest } from "@composer/desktop/shared/composition-plan-editor-model";
import { useChatPanelPlanEditor } from "./useChatPanelPlanEditor";

function validDraftMessage(toolCallId: string): UIMessage {
  const plan = createGenerationCompositionPlan([
    {
      text: "[Intro]",
      durationMs: 5000,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    },
  ]);
  return {
    id: `msg-${toolCallId}`,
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
    id: `msg-${toolCallId}`,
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

describe("useChatPanelPlanEditor", () => {
  beforeEach(() => {
    resetCompositionPlanEditorIdsForTest();
  });

  it("preserves an active clip session when Use latest hits an unsupported draft", () => {
    const clipPlan = createGenerationCompositionPlan([
      {
        text: "[Clip]",
        durationMs: 6000,
        positiveStyles: ["pop"],
        negativeStyles: [],
      },
    ]);
    const handled = vi.fn();
    const { result } = renderHook(() =>
      useChatPanelPlanEditor({
        messages: [unsupportedDraftMessage("call-2")],
        persistenceKey: "0:project-1",
        planOpenRequest: { clipId: "clip-1", plan: clipPlan },
        onPlanOpenRequestHandled: handled,
      }),
    );

    expect(result.current.mountedPlanSource?.sourceKey).toBe("clip:clip-1");
    expect(handled).toHaveBeenCalledOnce();

    act(() => {
      result.current.handleUseLatestChatDraft();
    });

    expect(result.current.mountedPlanSource?.sourceKey).toBe("clip:clip-1");
    expect(result.current.planUnsupportedMessage).toMatch(/audio-reference section/i);
  });

  it("restores the open draft action after dismissing an unsupported attempt", () => {
    const { result } = renderHook(() =>
      useChatPanelPlanEditor({
        messages: [unsupportedDraftMessage("call-1")],
        persistenceKey: "0:project-1",
      }),
    );

    act(() => {
      result.current.handleOpenAvailableChatDraft();
    });

    expect(result.current.mountedPlanSource).toBeNull();
    expect(result.current.planUnsupportedMessage).toMatch(/audio-reference section/i);

    act(() => {
      result.current.handleDismissUnsupportedMessage();
    });

    expect(result.current.planUnsupportedMessage).toBeNull();
    expect(result.current.hasUnopenedChatDraft).toBe(true);
  });

  it("opens a newer valid draft after an unsupported attempt", () => {
    const { result, rerender } = renderHook(
      ({ messages }: { messages: UIMessage[] }) =>
        useChatPanelPlanEditor({
          messages,
          persistenceKey: "0:project-1",
        }),
      {
        initialProps: {
          messages: [unsupportedDraftMessage("call-1")],
        },
      },
    );

    act(() => {
      result.current.handleOpenAvailableChatDraft();
    });
    expect(result.current.planUnsupportedMessage).toMatch(/audio-reference section/i);

    rerender({
      messages: [
        unsupportedDraftMessage("call-1"),
        validDraftMessage("call-2"),
      ],
    });

    expect(result.current.canOpenAvailableChatDraft).toBe(true);

    act(() => {
      result.current.handleOpenAvailableChatDraft();
    });

    expect(result.current.mountedPlanSource?.sourceKey).toBe("chat:call-2");
    expect(result.current.planUnsupportedMessage).toBeNull();
  });

  it("consumes unsupported clip requests immediately without mounting", () => {
    const unsupportedClipPlan = compositionPlanSchema.parse({
      chunks: [
        {
          kind: "audioReference",
          songId: "song-clip",
          rangeMs: { startMs: 0, endMs: 5000 },
        },
      ],
    });
    const handled = vi.fn();
    const { result } = renderHook(() =>
      useChatPanelPlanEditor({
        messages: [],
        persistenceKey: "0:project-1",
        planOpenRequest: { clipId: "clip-1", plan: unsupportedClipPlan },
        onPlanOpenRequestHandled: handled,
      }),
    );

    expect(handled).toHaveBeenCalledOnce();
    expect(result.current.mountedPlanSource).toBeNull();
    expect(result.current.planUnsupportedMessage).toMatch(/audio-reference section/i);

    act(() => {
      result.current.handleDismissUnsupportedMessage();
    });

    expect(result.current.planUnsupportedMessage).toBeNull();
  });
});
