// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import type { UIMessage } from "ai";
import { describe, expect, it, beforeEach } from "vitest";

import {
  createGenerationCompositionPlan,
} from "@composer/song/composition-plan";
import { resetCompositionPlanEditorIdsForTest } from "@composer/desktop/shared/composition-plan-editor-model";
import { useCompositionPlanEditorState } from "./useCompositionPlanEditorState";

function draftMessage(toolCallId: string, messageId: string): UIMessage {
  const plan = createGenerationCompositionPlan([
    {
      text: "[Intro]",
      durationMs: 5000,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    },
  ]);
  return {
    id: messageId,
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

describe("useCompositionPlanEditorState", () => {
  beforeEach(() => {
    resetCompositionPlanEditorIdsForTest();
  });

  it("creates mount sources only through explicit actions", () => {
    const messages = [draftMessage("call-1", "m1")];
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({ messages }),
    );

    const source = result.current.createMountSourceFromLatestDraft();
    expect(source?.ok).toBe(true);
    if (source?.ok) {
      expect(source.source.sourceKind).toBe("chat-draft");
      expect(source.source.sourceKey).toBe("chat:call-1");
    }
  });

  it("reports when latest chat draft differs from a clip session", () => {
    const clipPlan = createGenerationCompositionPlan([
      {
        text: "[Chorus]",
        durationMs: 8000,
        positiveStyles: ["pop"],
        negativeStyles: [],
      },
    ]);
    const messages = [
      draftMessage("call-1", "m1"),
      draftMessage("call-2", "m2"),
    ];
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({ messages }),
    );

    const clipSource = result.current.createMountSourceFromPlan(
      "clip:clip-1",
      "clip-plan",
      clipPlan,
    );
    expect(clipSource.ok).toBe(true);
    if (clipSource.ok) {
      expect(result.current.canUseLatestChatDraft(clipSource.source)).toBe(true);
    }

    const chatSource = result.current.createMountSourceFromLatestDraft();
    expect(chatSource?.ok).toBe(true);
    if (chatSource?.ok) {
      expect(chatSource.source.sourceKey).toBe("chat:call-2");
      expect(result.current.canUseLatestChatDraft(chatSource.source)).toBe(false);
    }
  });

  it("creates clip mount sources from external requests", () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Clip]",
        durationMs: 6000,
        positiveStyles: ["pop"],
        negativeStyles: [],
      },
    ]);
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({ messages: [] }),
    );

    const source = result.current.createMountSourceFromClipRequest({
      clipId: "clip-1",
      plan,
    });
    expect(source).toEqual({
      ok: true,
      source: {
        sourceKey: "clip:clip-1",
        sourceKind: "clip-plan",
        plan,
      },
    });
  });
});
