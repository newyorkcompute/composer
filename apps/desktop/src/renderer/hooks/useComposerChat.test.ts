// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const cancelTrackedMusicRequests = vi.fn();
const stopChat = vi.fn();
const addToolResult = vi.fn();
const dispatch = vi.fn();
const executeChatTool = vi.fn();
const session = vi.hoisted(() => ({ projectGeneration: 0 }));
type ToolCall = { toolCall: { toolName: string; toolCallId: string; input: unknown } };
let onToolCall: (call: ToolCall) => Promise<void>;

vi.mock("@ai-sdk/react", () => ({
  useChat: (options: { onToolCall: typeof onToolCall }) => {
    onToolCall = options.onToolCall;
    return chat;
  },
  lastAssistantMessageIsCompleteWithToolCalls: () => false,
}));
const chat = {
    sendMessage: vi.fn(),
    regenerate: vi.fn(),
    stop: () => stopChat(),
    clearError: vi.fn(),
    status: "ready",
    messages: [],
    error: undefined,
    setMessages: vi.fn(),
    addToolResult: (...args: unknown[]) => addToolResult(...args),
};

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: {
      committed: { id: "project-1", tracks: [], selection: {}, lengthBars: 32 },
      preview: null,
    },
    dispatch,
    ...session,
  }),
}));

vi.mock("@/lib/agent/chat-tools", () => ({
  clearPendingPreviewAssets: vi.fn(),
  executeChatTool: (...args: unknown[]) => executeChatTool(...args),
  takePendingPreviewAssetsForGeneration: vi.fn(() => []),
}));

vi.mock("@/lib/music/music-request-tracker", () => ({
  cancelTrackedMusicRequests: (...args: unknown[]) =>
    cancelTrackedMusicRequests(...args),
}));

import { useComposerChat } from "./useComposerChat";

describe("useComposerChat", () => {
  beforeEach(() => {
    cancelTrackedMusicRequests.mockReset();
    stopChat.mockReset();
    Object.assign(globalThis.window, {
      composer: {
        chat: {
          load: vi.fn().mockResolvedValue(null),
          save: vi.fn(),
        },
        projects: {
          clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
        },
      },
    });
  });

  it("cancels all tracked music requests when chat stop is invoked", () => {
    const { result } = renderHook(() => useComposerChat({}));

    cancelTrackedMusicRequests.mockClear();
    stopChat.mockClear();

    result.current.stop();

    expect(cancelTrackedMusicRequests).toHaveBeenCalledOnce();
    expect(stopChat).toHaveBeenCalledOnce();
  });

  it("stops the assistant when another song opens, and keeps its late edits out of it", async () => {
    let finishThinking: () => void = () => undefined;
    executeChatTool.mockImplementation(
      async (_name, _input, deps: { dispatch: (action: unknown) => void }) => {
        await new Promise<void>((resolve) => { finishThinking = resolve; });
        deps.dispatch({ type: "SET_TEMPO", tempo: 140 });
      },
    );
    const { rerender } = renderHook(() => useComposerChat({}));
    stopChat.mockClear();
    const call = onToolCall({
      toolCall: { toolName: "setTempo", toolCallId: "call-1", input: {} },
    });
    await vi.waitFor(() => expect(executeChatTool).toHaveBeenCalledOnce());

    session.projectGeneration = 1;
    rerender();
    await act(async () => {
      finishThinking();
      await call;
    });

    expect(stopChat).toHaveBeenCalledOnce();
    expect(dispatch).not.toHaveBeenCalled();
    expect(addToolResult).not.toHaveBeenCalled();
  });

  it("shows the saved chat in Strict Mode, which runs effects twice", async () => {
    const messages = [{ id: "m1", role: "user", parts: [] }];
    vi.mocked(window.composer.chat.load).mockResolvedValue({
      chatId: "project-1",
      messages,
      checkpointIds: [],
    } as never);

    renderHook(() => useComposerChat({}), { wrapper: StrictMode });

    await vi.waitFor(() => expect(chat.setMessages).toHaveBeenLastCalledWith(messages));
  });
});
