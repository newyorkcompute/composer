import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@/lib/project/demo";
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
const resolveConfig = vi.fn();

describe("registerAgentIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    trustedWindow.mockReset();
    getStatus.mockReset();
    stream.mockReset();
    abort.mockReset();
    resolveConfig.mockReset();

    getStatus.mockResolvedValue({ providerId: "gemini", configured: true });
    resolveConfig.mockResolvedValue({
      apiKey: "sk-test",
      baseURL: "https://api.openai.com/v1",
      model: "gpt-5.4-mini",
    });

    const { registerAgentIpcHandlers } = await import("./registerAgentIpcHandlers");
    registerAgentIpcHandlers(
      trustedWindow,
      {
        getStatus,
        stream,
        abort,
      } as never,
      {
        resolveConfig,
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

  it("returns null from planner when stored config resolution fails", async () => {
    trustedWindow.mockReturnValue({ isDestroyed: () => false });
    resolveConfig.mockRejectedValue(
      new Error("Saved OpenAI credentials could not be read."),
    );
    const handler = handlers.get(IPC_CHANNELS.plannerPlan);
    const context = buildCompactProjectContext(DEMO_PROJECT);

    await expect(
      handler?.({}, { prompt: "Add drums", context }),
    ).resolves.toBeNull();
  });
});
