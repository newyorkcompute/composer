// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import type { UIMessage } from "ai";
import { describe, expect, it, beforeEach } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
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

  it("never auto-opens chat drafts", () => {
    const messages = [draftMessage("call-1", "m1")];
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({ messages }),
    );

    expect(result.current.hasUnopenedChatDraft).toBe(true);
    expect(result.current.createMountSourceFromLatestDraft()?.sourceKey).toBe(
      "chat:call-1",
    );
  });

  it("creates mount sources only through explicit actions", () => {
    const messages = [draftMessage("call-1", "m1")];
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({ messages }),
    );

    const source = result.current.createMountSourceFromLatestDraft();
    expect(source?.sourceKind).toBe("chat-draft");
    expect(source?.sourceKey).toBe("chat:call-1");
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
    expect(result.current.canUseLatestChatDraft(clipSource)).toBe(true);

    const chatSource = result.current.createMountSourceFromLatestDraft();
    expect(chatSource?.sourceKey).toBe("chat:call-2");
    expect(result.current.canUseLatestChatDraft(chatSource)).toBe(false);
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
      sourceKey: "clip:clip-1",
      sourceKind: "clip-plan",
      plan,
    });
  });
});
