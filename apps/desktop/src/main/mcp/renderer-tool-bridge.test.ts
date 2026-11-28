import { describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { McpToolCallRequest } from "../../shared/mcp";
import {
  RendererEditorToolBridge,
  type EditorToolCallTarget,
} from "./renderer-tool-bridge";

function target(): EditorToolCallTarget & {
  send: ReturnType<typeof vi.fn<(channel: string, payload: McpToolCallRequest) => void>>;
} {
  return {
    isDestroyed: () => false,
    send: vi.fn<(channel: string, payload: McpToolCallRequest) => void>(),
  };
}

describe("RendererEditorToolBridge", () => {
  it("rejects calls until the editor marks itself ready", async () => {
    const bridge = new RendererEditorToolBridge({ getTarget: target });
    await expect(bridge.call("getProjectOverview", {})).rejects.toThrow(
      /not ready/,
    );
  });

  it("sends a tool call and resolves the editor result", async () => {
    const editor = target();
    const bridge = new RendererEditorToolBridge({ getTarget: () => editor });
    bridge.setReady(true);
    const pending = bridge.call("setTempo", { tempo: 100 });
    const request = editor.send.mock.calls[0]?.[1] as McpToolCallRequest;
    expect(editor.send).toHaveBeenCalledWith(IPC_CHANNELS.mcpToolCall, request);
    expect(request.name).toBe("setTempo");
    expect(request.arguments).toEqual({ tempo: 100 });

    bridge.settle({ id: request.id, ok: true, output: { tempo: 100 } });
    await expect(pending).resolves.toEqual({ tempo: 100 });
  });

  it("rejects when the editor reports a failure and when it never answers", async () => {
    const editor = target();
    const bridge = new RendererEditorToolBridge({
      getTarget: () => editor,
      timeoutMs: 20,
    });
    bridge.setReady(true);

    const failed = bridge.call("applyPreview", {});
    const failedRequest = editor.send.mock.calls[0]?.[1] as McpToolCallRequest;
    bridge.settle({
      id: failedRequest.id,
      ok: false,
      errorText: "No preview to apply.",
    });
    await expect(failed).rejects.toThrow("No preview to apply.");

    const timedOut = bridge.call("getProjectOverview", {});
    await expect(timedOut).rejects.toThrow(/timed out/);
  });

  it("rejects an invalid tool result", () => {
    const bridge = new RendererEditorToolBridge({ getTarget: target });
    expect(() => bridge.settle({ id: "nope" })).toThrow(/invalid mcp tool result/i);
  });

  it("rejects in-flight calls when the editor closes", async () => {
    const editor = target();
    const bridge = new RendererEditorToolBridge({ getTarget: () => editor });
    bridge.setReady(true);
    const pending = bridge.call("setTempo", { tempo: 90 });
    const closed = expect(pending).rejects.toThrow("Composer editor is not open.");
    bridge.setReady(false);
    await closed;
    await expect(bridge.call("getProjectOverview", {})).rejects.toThrow(
      /not ready/,
    );
  });

  it("rejects in-flight calls when the window is already gone", async () => {
    let open = true;
    const editor = target();
    const bridge = new RendererEditorToolBridge({
      getTarget: () => (open ? editor : null),
    });
    bridge.setReady(true);
    const pending = bridge.call("setTempo", { tempo: 90 });
    const closed = expect(pending).rejects.toThrow("Composer editor is not open.");
    open = false;
    await expect(bridge.call("getProjectOverview", {})).rejects.toThrow(
      "Composer editor is not open.",
    );
    await closed;
  });
});
