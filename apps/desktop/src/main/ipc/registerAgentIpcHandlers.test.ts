import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";

const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

const trustedWindow = vi.fn();
const getStatus = vi.fn();
const stream = vi.fn();
const abort = vi.fn();

describe("registerAgentIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    trustedWindow.mockReset();
    getStatus.mockReset();
    stream.mockReset();
    abort.mockReset();

    getStatus.mockResolvedValue({ providerId: "gemini", configured: true });

    const { registerAgentIpcHandlers } = await import("./registerAgentIpcHandlers");
    registerAgentIpcHandlers(
      trustedWindow,
      {
        getStatus,
        stream,
        abort,
      } as never,
    );
  });

  it("returns agent availability without exposing secrets", async () => {
    trustedWindow.mockReturnValue({ isDestroyed: () => false });
    const handler = handlers.get(IPC_CHANNELS.agentStatus);

    await expect(handler?.({}, {})).resolves.toEqual({
      providerId: "gemini",
      configured: true,
    });
  });

  it("rejects untrusted agent status checks", async () => {
    trustedWindow.mockImplementation(() => {
      throw new Error("Rejected IPC from an untrusted renderer.");
    });
    const handler = handlers.get(IPC_CHANNELS.agentStatus);

    await expect(async () => handler?.({}, {})).rejects.toThrow(
      /untrusted renderer/i,
    );
    expect(getStatus).not.toHaveBeenCalled();
  });
});
