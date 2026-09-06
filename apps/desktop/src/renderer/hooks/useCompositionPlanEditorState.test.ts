// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import type { UIMessage } from "ai";
import { describe, expect, it, beforeEach } from "vitest";

import { createGenerationCompositionPlan, compositionPlanSchema } from "@composer/desktop/shared/music-generation-schema";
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
    const mountResult = result.current.createMountSourceFromLatestDraft();
    expect(mountResult?.ok).toBe(true);
    if (mountResult?.ok) {
      expect(mountResult.source.sourceKey).toBe("chat:call-1");
    }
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

  it("returns unsupported mount results for audio-reference chat drafts", () => {
    const plan = compositionPlanSchema.parse({
      chunks: [
        {
          kind: "audioReference",
          songId: "song-1",
          rangeMs: { startMs: 0, endMs: 5000 },
        },
      ],
    });
    const messages = [
      {
        id: "m1",
        role: "assistant",
        parts: [
          {
            type: "tool-draftCompositionPlan",
            toolCallId: "call-1",
            state: "output-available",
            input: {},
            output: { plan },
          },
        ],
      } as unknown as UIMessage,
    ];
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({ messages }),
    );

    const mountResult = result.current.createMountSourceFromLatestDraft();
    expect(mountResult?.ok).toBe(false);
    if (mountResult && !mountResult.ok) {
      expect(mountResult.unsupportedMessage).toMatch(/audio-reference section/);
    }
  });
});
