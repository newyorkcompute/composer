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
const listCatalog = vi.fn();
const listUserPlugins = vi.fn();
const getPluginsRoot = vi.fn();
const revealPluginsFolder = vi.fn();

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = handlers.get(channel);
  expect(handler, channel).toBeTypeOf("function");
  return handler?.({}, ...args);
}

describe("registerPluginHostIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    vi.clearAllMocks();

    const { registerPluginHostIpcHandlers } = await import(
      "./registerPluginHostIpcHandlers"
    );
    registerPluginHostIpcHandlers(trustedWindow, {
      listCatalog,
      listUserPlugins,
      getPluginsRoot,
      revealPluginsFolder,
    } as never);
  });

  it("lists the full plugin catalog", async () => {
    const catalog = [{ id: "composer.builtin.delay" }];
    listCatalog.mockResolvedValue(catalog);

    await expect(invoke(IPC_CHANNELS.pluginsList)).resolves.toEqual(catalog);
    expect(listCatalog).toHaveBeenCalledOnce();
  });

  it("lists user plugins only", async () => {
    const user = [{ id: "acme.echo", source: "user" }];
    listUserPlugins.mockResolvedValue(user);

    await expect(invoke(IPC_CHANNELS.pluginsListUser)).resolves.toEqual(user);
    expect(listUserPlugins).toHaveBeenCalledOnce();
  });

  it("returns the plugins root path", async () => {
    getPluginsRoot.mockReturnValue("/data/plugins");

    await expect(invoke(IPC_CHANNELS.pluginsGetRoot)).resolves.toBe("/data/plugins");
  });

  it("reveals the plugins folder", async () => {
    revealPluginsFolder.mockResolvedValue(undefined);

    await expect(invoke(IPC_CHANNELS.pluginsRevealFolder)).resolves.toBeUndefined();
    expect(revealPluginsFolder).toHaveBeenCalledOnce();
  });

  it("rejects untrusted plugin invocations", async () => {
    trustedWindow.mockImplementation(() => {
      throw new Error("Rejected IPC from an untrusted renderer.");
    });
    const cases: Array<[string, unknown[]]> = [
      [IPC_CHANNELS.pluginsList, []],
      [IPC_CHANNELS.pluginsListUser, []],
      [IPC_CHANNELS.pluginsGetRoot, []],
      [IPC_CHANNELS.pluginsRevealFolder, []],
    ];

    for (const [channel, args] of cases) {
      await expect(invoke(channel, ...args), channel).rejects.toThrow(
        /untrusted renderer/i,
      );
    }

    expect(listCatalog).not.toHaveBeenCalled();
    expect(listUserPlugins).not.toHaveBeenCalled();
    expect(getPluginsRoot).not.toHaveBeenCalled();
    expect(revealPluginsFolder).not.toHaveBeenCalled();
  });
});