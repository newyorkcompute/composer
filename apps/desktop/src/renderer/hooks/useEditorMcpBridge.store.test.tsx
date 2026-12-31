// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { McpToolCallRequest } from "../../shared/mcp";
import { ProjectStoreProvider } from "./useProjectStore";
import { useEditorMcpBridge } from "./useEditorMcpBridge";

it("shows each tool the changes made by the tools before it", async () => {
  let call: ((request: McpToolCallRequest) => void) | undefined;
  const complete = vi.fn().mockResolvedValue(undefined);
  const nothing = vi.fn().mockResolvedValue(undefined);
  const subscribe = vi.fn(() => () => undefined);
  window.composer = {
    projects: {
      getGeneration: vi.fn().mockResolvedValue({
        projectGeneration: 1,
        viewState: { browserOpen: true, snapMode: "1/16" },
      }),
      loadRecovery: vi.fn().mockResolvedValue(null),
      autosave: nothing,
      setDirty: nothing,
    },
    app: {
      onMenuCommand: subscribe,
      onProjectOpened: subscribe,
      onPreviewDiscardedByMain: subscribe,
      onVersionRestored: subscribe,
      onSaveBeforeClose: subscribe,
      onAutosaveRequested: subscribe,
      setHistoryState: nothing,
    },
    mcp: {
      setReady: nothing,
      complete,
      onToolCall: (listener: typeof call) => {
        call = listener;
        return () => undefined;
      },
    },
  } as unknown as typeof window.composer;
  renderHook(
    () =>
      useEditorMcpBridge({
        audioReferenceConditioningTarget: null,
        moveCycleWithBars: () => undefined,
      }),
    { wrapper: ProjectStoreProvider },
  );
  await vi.waitFor(() => expect(call).toBeDefined());

  const requests: Array<[McpToolCallRequest["name"], Record<string, unknown>]> = [
    ["setKey", { key: "A" }],
    ["setTempo", { tempo: 97 }],
    ["editSections", { add: [{ name: "Intro", startBar: 0, endBar: 4 }] }],
    ["editSections", { add: [{ name: "Drop", startBar: 4, endBar: 8 }] }],
    ["editSections", { remove: ["missing"] }],
  ];
  requests.forEach(([name, args], index) =>
    call!({ id: String(index), name, arguments: args }),
  );

  await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(5));
  expect(complete.mock.calls.map(([result]) => result.output)).toMatchObject([
    { ok: true, key: "A" },
    { ok: true, tempo: 97 },
    { ok: true, sections: [{ name: "Intro" }] },
    { ok: true, sections: [{ name: "Intro" }, { name: "Drop" }] },
    { ok: false, sections: [{ name: "Intro" }, { name: "Drop" }] },
  ]);
});
