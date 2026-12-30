// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { McpToolCallRequest } from "../../shared/mcp";
import { getComposerChatBusy } from "@/lib/preview/composer-chat-activity";
import { createInitialStore } from "@composer/song";
import { useEditorMcpBridge } from "./useEditorMcpBridge";

const dispatch = vi.fn();
let projectSessionReady = true;

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: createInitialStore(),
    dispatch,
    projectGeneration: 2,
  }),
  useProjectStoreMeta: () => ({
    projectSessionReady,
  }),
}));

describe("useEditorMcpBridge", () => {
  const complete = vi.fn();
  const setReady = vi.fn();
  let listener: ((request: McpToolCallRequest) => void) | undefined;

  beforeEach(() => {
    dispatch.mockReset();
    complete.mockReset();
    setReady.mockReset();
    complete.mockResolvedValue(undefined);
    projectSessionReady = true;
    listener = undefined;
    Object.assign(window, {
      composer: {
        mcp: {
          status: vi.fn(),
          setReady,
          complete,
          onToolCall: (next: (request: McpToolCallRequest) => void) => {
            listener = next;
            return () => {
              listener = undefined;
            };
          },
        },
        projects: {
          clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
        },
      },
    });
  });

  it("marks the editor ready and returns a tool result", async () => {
    renderHook(() =>
      useEditorMcpBridge({
        audioReferenceConditioningTarget: null,
        moveCycleWithBars: () => undefined,
      }),
    );
    expect(setReady).toHaveBeenCalledWith(true);

    listener?.({
      id: "11111111-1111-4111-8111-111111111111",
      name: "setTempo",
      arguments: { tempo: 128 },
    });
    expect(getComposerChatBusy()).toBe(true);

    await vi.waitFor(() => {
      expect(complete).toHaveBeenCalledWith({
        id: "11111111-1111-4111-8111-111111111111",
        ok: true,
        output: expect.objectContaining({ ok: true }),
      });
    });
    await vi.waitFor(() => {
      expect(getComposerChatBusy()).toBe(false);
    });
  });

  it("stays quiet until the project session has finished loading", () => {
    projectSessionReady = false;
    const view = renderHook(() =>
      useEditorMcpBridge({
        audioReferenceConditioningTarget: null,
        moveCycleWithBars: () => undefined,
      }),
    );
    expect(setReady).not.toHaveBeenCalled();
    expect(listener).toBeUndefined();

    projectSessionReady = true;
    view.rerender();
    expect(setReady).toHaveBeenCalledWith(true);
    expect(listener).toBeTypeOf("function");
  });
});
