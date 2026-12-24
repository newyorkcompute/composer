// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const cancelTrackedMusicRequests = vi.fn();
const clearTrackedMusicProgress = vi.fn();
const stopChat = vi.fn();

vi.mock("@ai-sdk/react", () => ({
  useChat: () => ({
    sendMessage: vi.fn(),
    regenerate: vi.fn(),
    stop: stopChat,
    clearError: vi.fn(),
    status: "ready",
    messages: [],
    error: undefined,
    setMessages: vi.fn(),
    addToolResult: vi.fn(),
  }),
  lastAssistantMessageIsCompleteWithToolCalls: () => false,
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: {
      committed: { id: "project-1", tracks: [], selection: {}, lengthBars: 32 },
      preview: null,
    },
    dispatch: vi.fn(),
    projectGeneration: 0,
  }),
}));

vi.mock("@/lib/agent/chat-tools", () => ({
  clearPendingPreviewAssets: vi.fn(),
  executeChatTool: vi.fn(),
  takePendingPreviewAssets: vi.fn(() => []),
}));

vi.mock("@/lib/music/music-request-tracker", () => ({
  cancelTrackedMusicRequests: (...args: unknown[]) =>
    cancelTrackedMusicRequests(...args),
}));

vi.mock("@/lib/music/music-ipc", () => ({
  clearTrackedMusicProgress: (...args: unknown[]) =>
    clearTrackedMusicProgress(...args),
}));

import { useComposerChat } from "./useComposerChat";

describe("useComposerChat stop", () => {
  beforeEach(() => {
    cancelTrackedMusicRequests.mockReset();
    clearTrackedMusicProgress.mockReset();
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
    clearTrackedMusicProgress.mockClear();

    result.current.stop();

    expect(cancelTrackedMusicRequests).toHaveBeenCalledOnce();
    expect(clearTrackedMusicProgress).toHaveBeenCalledOnce();
    expect(stopChat).toHaveBeenCalledOnce();
  });
});
