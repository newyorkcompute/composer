import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { DEMO_PROJECT } from "../../renderer/lib/project";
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
const load = vi.fn();
const save = vi.fn();
const saveCheckpoint = vi.fn();
const loadCheckpoint = vi.fn();

const CHAT = {
  version: 1 as const,
  chatId: "chat-1",
  updatedAt: "2026-11-26T18:00:00.000Z",
  messages: [{ id: "m1", role: "user" as const, parts: [{ type: "text" }] }],
};

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = handlers.get(channel);
  expect(handler, channel).toBeTypeOf("function");
  return handler?.({}, ...args);
}

describe("registerChatIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    vi.clearAllMocks();
    trustedWindow.mockReturnValue({ id: "main" });

    const { registerChatIpcHandlers } = await import("./registerChatIpcHandlers");
    registerChatIpcHandlers(trustedWindow, { load, save, saveCheckpoint, loadCheckpoint } as never);
  });

  it("loads the stored chat for a trusted renderer", async () => {
    load.mockReturnValue(CHAT);

    await expect(invoke(IPC_CHANNELS.chatLoad)).resolves.toEqual(CHAT);
    expect(load).toHaveBeenCalledOnce();
  });

  it("saves a parsed chat and drops unknown fields", async () => {
    save.mockReturnValue(CHAT);

    await expect(
      invoke(IPC_CHANNELS.chatSave, { ...CHAT, apiKey: "sk-test" }),
    ).resolves.toEqual(CHAT);

    expect(save).toHaveBeenCalledWith(CHAT);
  });

  it("rejects a chat that does not match the stored schema", async () => {
    await expect(
      invoke(IPC_CHANNELS.chatSave, { ...CHAT, version: 2 }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      invoke(IPC_CHANNELS.chatSave, {
        ...CHAT,
        messages: [{ id: "m1", role: "tool", parts: [] }],
      }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(save).not.toHaveBeenCalled();
  });

  it("saves and loads a song state, but only by a plain id", async () => {
    loadCheckpoint.mockReturnValue(DEMO_PROJECT);
    await invoke(IPC_CHANNELS.chatSaveCheckpoint, "m1", DEMO_PROJECT);
    expect(saveCheckpoint).toHaveBeenCalledWith("m1", DEMO_PROJECT);
    await expect(invoke(IPC_CHANNELS.chatLoadCheckpoint, "m1")).resolves.toEqual(DEMO_PROJECT);

    for (const id of ["../m1", "a/b", ""]) {
      await expect(
        invoke(IPC_CHANNELS.chatSaveCheckpoint, id, DEMO_PROJECT),
      ).rejects.toBeInstanceOf(ZodError);
      await expect(invoke(IPC_CHANNELS.chatLoadCheckpoint, id)).rejects.toBeInstanceOf(ZodError);
    }
    expect(saveCheckpoint).toHaveBeenCalledOnce();
    expect(loadCheckpoint).toHaveBeenCalledOnce();
  });

  it("rejects untrusted chat load and save", async () => {
    trustedWindow.mockImplementation(() => {
      throw new Error("Rejected IPC from an untrusted renderer.");
    });

    await expect(invoke(IPC_CHANNELS.chatLoad)).rejects.toThrow(
      /untrusted renderer/i,
    );
    await expect(invoke(IPC_CHANNELS.chatSave, CHAT)).rejects.toThrow(
      /untrusted renderer/i,
    );
    expect(load).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
