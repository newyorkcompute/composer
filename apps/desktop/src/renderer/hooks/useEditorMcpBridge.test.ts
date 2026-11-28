// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { McpToolCallRequest } from "../../shared/mcp";
import { createInitialStore } from "@/lib/project";
import { useEditorMcpBridge } from "./useEditorMcpBridge";

const dispatch = vi.fn();

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: createInitialStore(),
    dispatch,
    projectGeneration: 2,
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
        audioStemSeparationTarget: null,
        audioReferenceConditioningTarget: null,
      }),
    );
    expect(setReady).toHaveBeenCalledWith(true);

    listener?.({
      id: "11111111-1111-4111-8111-111111111111",
      name: "applyPreview",
      arguments: {},
    });

    await vi.waitFor(() => {
      expect(complete).toHaveBeenCalledWith({
        id: "11111111-1111-4111-8111-111111111111",
        ok: true,
        output: { ok: false, error: "No preview to apply." },
      });
    });
  });
});
