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

const mainWindow = { id: "main" };
const trustedWindow = vi.fn();
const listRoots = vi.fn();
const addRoot = vi.fn();
const removeRoot = vi.fn();
const listEntries = vi.fn();
const readFile = vi.fn();
const importAudioFromBytes = vi.fn();

const ENTRY_ID = "12345678";
const CONTEXT = { projectGeneration: 2 };

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = handlers.get(channel);
  expect(handler, channel).toBeTypeOf("function");
  return handler?.({}, ...args);
}

describe("registerSampleLibraryIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    vi.clearAllMocks();
    trustedWindow.mockReturnValue(mainWindow);

    const { registerSampleLibraryIpcHandlers } = await import(
      "./registerSampleLibraryIpcHandlers"
    );
    registerSampleLibraryIpcHandlers(
      trustedWindow,
      {
        listRoots,
        addRoot,
        removeRoot,
        listEntries,
        readFile,
      } as never,
      { importAudioFromBytes } as never,
    );
  });

  it("lists roots for a trusted renderer", async () => {
    const roots = [{ path: "/samples", name: "Samples" }];
    listRoots.mockReturnValue(roots);

    await expect(invoke(IPC_CHANNELS.libraryListRoots)).resolves.toEqual(roots);
  });

  it("adds a root using the trusted window", async () => {
    const root = { path: "/drums", name: "Drums" };
    addRoot.mockResolvedValue(root);

    await expect(invoke(IPC_CHANNELS.libraryAddRoot)).resolves.toEqual(root);
    expect(addRoot).toHaveBeenCalledWith(mainWindow);
  });

  it("removes a non-empty root path", async () => {
    removeRoot.mockReturnValue(true);

    await expect(
      invoke(IPC_CHANNELS.libraryRemoveRoot, "/samples"),
    ).resolves.toBe(true);
    expect(removeRoot).toHaveBeenCalledWith("/samples");

    removeRoot.mockClear();
    await expect(invoke(IPC_CHANNELS.libraryRemoveRoot, "")).rejects.toThrow(
      /invalid sample library root/i,
    );
    expect(removeRoot).not.toHaveBeenCalled();
  });

  it("treats only boolean true as a forced entry refresh", async () => {
    listEntries.mockReturnValue([]);

    await invoke(IPC_CHANNELS.libraryListEntries, true);
    await invoke(IPC_CHANNELS.libraryListEntries, "true");
    await invoke(IPC_CHANNELS.libraryListEntries, undefined);

    expect(listEntries).toHaveBeenNthCalledWith(1, true);
    expect(listEntries).toHaveBeenNthCalledWith(2, false);
    expect(listEntries).toHaveBeenNthCalledWith(3, false);
  });

  it("reads a file only for an entry id of at least 8 characters", async () => {
    const file = { name: "kick.wav", data: new Uint8Array([1, 2]) };
    readFile.mockReturnValue(file);

    await expect(invoke(IPC_CHANNELS.libraryReadFile, ENTRY_ID)).resolves.toBe(
      file,
    );
    expect(readFile).toHaveBeenCalledWith(ENTRY_ID);

    readFile.mockClear();
    await expect(
      invoke(IPC_CHANNELS.libraryReadFile, "short"),
    ).rejects.toThrow(/invalid sample library entry/i);
    expect(readFile).not.toHaveBeenCalled();
  });

  it("imports a library entry into the current project generation", async () => {
    const data = new Uint8Array([9, 8, 7]);
    const imported = {
      name: "kick.wav",
      assetPath: "assets/kick.wav",
      url: "composer-asset://kick.wav",
    };
    readFile.mockResolvedValue({ name: "kick.wav", data });
    importAudioFromBytes.mockResolvedValue(imported);

    await expect(
      invoke(IPC_CHANNELS.libraryImportEntry, ENTRY_ID, CONTEXT),
    ).resolves.toEqual(imported);

    expect(readFile).toHaveBeenCalledWith(ENTRY_ID);
    expect(importAudioFromBytes).toHaveBeenCalledWith("kick.wav", data, 2);
  });

  it("does not read a library file when the import context is invalid", async () => {
    await expect(
      invoke(IPC_CHANNELS.libraryImportEntry, "short", CONTEXT),
    ).rejects.toThrow(/invalid sample library entry/i);
    await expect(
      invoke(IPC_CHANNELS.libraryImportEntry, ENTRY_ID, { projectGeneration: 1.5 }),
    ).rejects.toThrow(/invalid import context/i);

    expect(readFile).not.toHaveBeenCalled();
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });

  it("rejects untrusted library invocations", async () => {
    trustedWindow.mockImplementation(() => {
      throw new Error("Rejected IPC from an untrusted renderer.");
    });
    const cases: Array<[string, unknown[]]> = [
      [IPC_CHANNELS.libraryListRoots, []],
      [IPC_CHANNELS.libraryAddRoot, []],
      [IPC_CHANNELS.libraryRemoveRoot, ["/samples"]],
      [IPC_CHANNELS.libraryListEntries, [true]],
      [IPC_CHANNELS.libraryReadFile, [ENTRY_ID]],
      [IPC_CHANNELS.libraryImportEntry, [ENTRY_ID, CONTEXT]],
    ];

    for (const [channel, args] of cases) {
      await expect(invoke(channel, ...args), channel).rejects.toThrow(
        /untrusted renderer/i,
      );
    }

    expect(listRoots).not.toHaveBeenCalled();
    expect(addRoot).not.toHaveBeenCalled();
    expect(removeRoot).not.toHaveBeenCalled();
    expect(listEntries).not.toHaveBeenCalled();
    expect(readFile).not.toHaveBeenCalled();
    expect(importAudioFromBytes).not.toHaveBeenCalled();
  });
});
