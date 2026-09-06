// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook, act } from "@testing-library/react";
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

  it("does not auto-open persisted chat drafts on hydration", () => {
    const messages = [draftMessage("call-1", "m1")];
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({
        messages,
        persistenceKey: "0:project-a",
        externalOpenRequest: null,
      }),
    );

    expect(result.current.session).toBeNull();
    expect(result.current.hasUnopenedChatDraft).toBe(true);
  });

  it("opens persisted draft only when explicitly requested", () => {
    const messages = [draftMessage("call-1", "m1")];
    const { result } = renderHook(() =>
      useCompositionPlanEditorState({
        messages,
        persistenceKey: "0:project-a",
        externalOpenRequest: null,
      }),
    );

    act(() => {
      result.current.openLatestChatDraft();
    });
    expect(result.current.session?.sourceKey).toBe("chat:call-1");
  });

  it("keeps clip session when a newer chat draft arrives", () => {
    const clipPlan = createGenerationCompositionPlan([
      {
        text: "[Chorus]",
        durationMs: 8000,
        positiveStyles: ["pop"],
        negativeStyles: [],
      },
    ]);
    const initialMessages = [draftMessage("call-1", "m1")];
    const { result, rerender } = renderHook(
      (props: { messages: UIMessage[] }) =>
        useCompositionPlanEditorState({
          messages: props.messages,
          persistenceKey: "0:project-a",
          externalOpenRequest: null,
        }),
      { initialProps: { messages: initialMessages } },
    );

    act(() => {
      result.current.replaceSessionFromPlan("clip:clip-1", "clip-plan", clipPlan);
    });
    expect(result.current.session?.sourceKind).toBe("clip-plan");

    rerender({ messages: [...initialMessages, draftMessage("call-2", "m2")] });
    expect(result.current.session?.sourceKey).toBe("clip:clip-1");
    expect(result.current.canUseLatestChatDraft).toBe(true);
  });

  it("auto-opens a new live chat draft after hydration", () => {
    const initialMessages = [draftMessage("call-1", "m1")];
    const { result, rerender } = renderHook(
      (props: { messages: UIMessage[] }) =>
        useCompositionPlanEditorState({
          messages: props.messages,
          persistenceKey: "0:project-a",
          externalOpenRequest: null,
        }),
      { initialProps: { messages: initialMessages } },
    );

    expect(result.current.session).toBeNull();

    rerender({ messages: [...initialMessages, draftMessage("call-2", "m2")] });
    expect(result.current.session?.sourceKey).toBe("chat:call-2");
  });

  it("preserves user edits for the same chat draft source", () => {
    const messages = [draftMessage("call-1", "m1")];
    const { result, rerender } = renderHook(
      (props: { messages: UIMessage[] }) =>
        useCompositionPlanEditorState({
          messages: props.messages,
          persistenceKey: "0:project-a",
          externalOpenRequest: null,
        }),
      { initialProps: { messages } },
    );

    act(() => {
      result.current.openLatestChatDraft();
    });
    act(() => {
      result.current.dispatch({
        type: "updateChunk",
        chunkId: result.current.session!.chunks[0].id,
        patch: { text: "[Edited]" },
      });
    });

    rerender({ messages: [...messages] });
    expect(result.current.session?.chunks[0].text).toBe("[Edited]");
  });
});
