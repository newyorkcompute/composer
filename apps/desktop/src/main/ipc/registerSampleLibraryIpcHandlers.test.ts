import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../../shared/ipc";
import { handlers, invoke, rejectUntrusted } from "../../test/ipc-handlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const send = vi.fn();
const isDestroyed = vi.fn(() => false);
const mainWindow = {
  id: "main",
  isDestroyed,
  webContents: { send },
};
const trustedWindow = vi.fn();
const listRoots = vi.fn();
const addRoot = vi.fn();
const removeRoot = vi.fn();
const listEntries = vi.fn();
const readFile = vi.fn();
const importAudioFromBytes = vi.fn();
const listGenerated = vi.fn();
const readGenerated = vi.fn();
const count = vi.fn();

const ENTRY_ID = "12345678";
const CONTEXT = { projectGeneration: 2 };

describe("registerSampleLibraryIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    vi.clearAllMocks();
    isDestroyed.mockReturnValue(false);
    trustedWindow.mockReturnValue(mainWindow);
    readGenerated.mockResolvedValue(null);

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
      { list: listGenerated, readFile: readGenerated },
      { importAudioFromBytes } as never,
      count,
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

    expect(listEntries).toHaveBeenNthCalledWith(1, true, expect.any(Function));
    expect(listEntries).toHaveBeenNthCalledWith(2, false, expect.any(Function));
    expect(listEntries).toHaveBeenNthCalledWith(3, false, expect.any(Function));
  });

  it("sends parsed scan progress to the trusted window", async () => {
    listEntries.mockImplementation(
      async (_force: boolean, onProgress: (progress: unknown) => void) => {
        onProgress({ indexed: 1, found: 2, total: null });
        onProgress({ indexed: 2, found: 2, total: 2 });
        onProgress({ indexed: -1, found: 2, total: 2 });
        return { entries: [], truncated: false, rootCount: 1 };
      },
    );

    await invoke(IPC_CHANNELS.libraryListEntries, true);

    expect(send).toHaveBeenNthCalledWith(1, IPC_CHANNELS.libraryScanProgress, {
      indexed: 1,
      found: 2,
      total: null,
    });
    expect(send).toHaveBeenNthCalledWith(2, IPC_CHANNELS.libraryScanProgress, {
      indexed: 2,
      found: 2,
      total: 2,
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("does not send scan progress after the window is destroyed", async () => {
    isDestroyed.mockReturnValue(true);
    listEntries.mockImplementation(
      async (_force: boolean, onProgress: (progress: unknown) => void) => {
        onProgress({ indexed: 1, found: 1, total: 1 });
        return { entries: [], truncated: false, rootCount: 0 };
      },
    );

    await invoke(IPC_CHANNELS.libraryListEntries, false);

    expect(send).not.toHaveBeenCalled();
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
    expect(count).toHaveBeenCalledExactlyOnceWith("feature used", { feature: "sample" });
  });

  it("imports generated audio without looking in the sample folders", async () => {
    const data = new Uint8Array([4, 5]);
    readGenerated.mockResolvedValue({ name: "Warm pads.mp3", data });

    await invoke(IPC_CHANNELS.libraryImportEntry, ENTRY_ID, CONTEXT);

    expect(importAudioFromBytes).toHaveBeenCalledWith("Warm pads.mp3", data, 2);
    expect(readFile).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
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
    rejectUntrusted(trustedWindow);
    const cases: Array<[string, unknown[]]> = [
      [IPC_CHANNELS.libraryListRoots, []],
      [IPC_CHANNELS.libraryAddRoot, []],
      [IPC_CHANNELS.libraryRemoveRoot, ["/samples"]],
      [IPC_CHANNELS.libraryListEntries, [true]],
      [IPC_CHANNELS.libraryListGenerated, []],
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
