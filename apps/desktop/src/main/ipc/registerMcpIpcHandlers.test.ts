import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import { registerMcpIpcHandlers } from "./registerMcpIpcHandlers";
import { fakeProjectWindow, handlers, invoke, rejectUntrusted } from "../../test/ipc-handlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const trustedWindow = vi.fn();
const getStatus = vi.fn();
const setReady = vi.fn();
const settle = vi.fn();

describe("registerMcpIpcHandlers", () => {
  beforeEach(() => {
    handlers.clear();
    vi.clearAllMocks();
    trustedWindow.mockReturnValue(
      fakeProjectWindow({}, { toolBridge: { setReady, settle } }).window,
    );
    getStatus.mockReturnValue({
      running: true,
      url: "http://127.0.0.1:47321/mcp",
    });
    registerMcpIpcHandlers(
      trustedWindow,
      { getStatus } as never,
    );
  });

  it("returns the server status for a trusted renderer", async () => {
    await expect(invoke(IPC_CHANNELS.mcpGetStatus)).resolves.toMatchObject({
      url: "http://127.0.0.1:47321/mcp",
    });
    expect(getStatus).toHaveBeenCalledOnce();
  });

  it("marks the editor ready and settles a tool result", async () => {
    await invoke(IPC_CHANNELS.mcpSetReady, true);
    expect(setReady).toHaveBeenCalledWith(true);

    const result = {
      id: "11111111-1111-4111-8111-111111111111",
      ok: true,
      output: { ok: true },
    };
    await invoke(IPC_CHANNELS.mcpToolResult, result);
    expect(settle).toHaveBeenCalledWith(result);
  });

  it("rejects an untrusted renderer", async () => {
    rejectUntrusted(trustedWindow);
    await expect(invoke(IPC_CHANNELS.mcpGetStatus)).rejects.toThrow(
      /untrusted renderer/i,
    );
    expect(getStatus).not.toHaveBeenCalled();
  });
});
