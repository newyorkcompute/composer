import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ComposerDesktopApi } from "./shared/ipc";
import { IPC_CHANNELS } from "./shared/ipc";

const { invoke, on, removeListener, exposeInMainWorld } = vi.hoisted(() => ({
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
  exposeInMainWorld: vi.fn(),
}));

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke, on, removeListener },
}));

let api: ComposerDesktopApi;
let exposedAs: unknown;

describe("preload IPC bridge", () => {
  beforeAll(async () => {
    await import("./preload");
    const exposed = exposeInMainWorld.mock.calls[0];
    exposedAs = exposed?.[0];
    api = exposed?.[1] as ComposerDesktopApi;
  });

  beforeEach(() => {
    invoke.mockReset();
    on.mockReset();
    removeListener.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it("exposes the typed composer API and not raw ipcRenderer", () => {
    expect(exposedAs).toBe("composer");
    expect(api).not.toHaveProperty("ipcRenderer");
  });

  it("forwards project, file, library, chat, and close calls on their channels", async () => {
    const project = { id: "project-1" };
    const bytes = new Uint8Array([1, 2]);
    const context = { projectGeneration: 3 };
    const chat = { version: 1, chatId: "chat-1", messages: [] };
    const history = { canUndo: true, canRedo: false };

    await api.projects.open();
    await api.projects.save(project as never);
    await api.projects.saveAs(project as never);
    await api.projects.startNew();
    await api.projects.getGeneration();
    await api.projects.autosave(project as never, 3);
    await api.projects.loadRecovery();
    await api.projects.setDirty({
      contentDirty: true,
      previewActive: false,
      projectGeneration: 3,
      sequence: 1,
    });
    await api.projects.setViewState({ browserOpen: false, snapMode: "1/16" }, 3);
    await api.projects.syncPreviewManifest({ projectGeneration: 3, assets: [] }, 2);
    await api.projects.clearPreviewManifest(2);
    await api.projects.rejectPreviewManifest(3);
    await api.projects.confirmDiscard({
      hasUnsavedContent: true,
      hasActivePreview: false,
    });
    await api.files.importMidi();
    await api.files.importAudio();
    await api.files.importAudioData("take.wav", bytes, context);
    await api.files.deleteStagedAsset("assets/take.wav", context);
    await api.files.exportMidi("part.mid", bytes);
    await api.files.exportSong("mix.mp3", "mp3", bytes);
    await api.files.exportWavStems([{ fileName: "drums.wav", data: bytes }]);
    await api.files.showLastExport();
    await api.library.listRoots();
    await api.library.addRoot();
    await api.library.removeRoot("/samples");
    await api.library.listEntries(true);
    await api.library.readFile("12345678");
    await api.library.importEntry("12345678", context);
    await api.splice.status();
    await api.splice.connect();
    await api.splice.cancelConnect();
    await api.splice.disconnect();
    await api.splice.search({ query: "drums", page: 1 });
    await api.splice.openPage("sound-1");
    await api.splice.importSound({ id: "sound-1", name: "a.wav" }, context);
    await api.chat.load();
    await api.chat.save(chat as never, 3);
    await api.chat.saveCheckpoint("m1", project as never);
    await api.chat.loadCheckpoint("m1");
    await api.app.setHistoryState(history);
    await api.app.respondToClose(true);

    expect(invoke.mock.calls).toEqual([
      [IPC_CHANNELS.projectOpen],
      [IPC_CHANNELS.projectSave, project],
      [IPC_CHANNELS.projectSaveAs, project],
      [IPC_CHANNELS.projectStartNew],
      [IPC_CHANNELS.projectGetGeneration],
      [IPC_CHANNELS.projectAutosave, project, 3],
      [IPC_CHANNELS.projectRecovery],
      [
        IPC_CHANNELS.projectSetDirty,
        {
          contentDirty: true,
          previewActive: false,
          projectGeneration: 3,
          sequence: 1,
        },
      ],
      [IPC_CHANNELS.projectSetViewState, { browserOpen: false, snapMode: "1/16" }, 3],
      [
        IPC_CHANNELS.projectSyncPreviewManifest,
        { projectGeneration: 3, assets: [] },
        2,
      ],
      [IPC_CHANNELS.projectClearPreviewManifest, 2],
      [IPC_CHANNELS.projectRejectPreviewManifest, 3],
      [
        IPC_CHANNELS.projectConfirmDiscard,
        { hasUnsavedContent: true, hasActivePreview: false },
      ],
      [IPC_CHANNELS.importMidi],
      [IPC_CHANNELS.importAudio],
      [IPC_CHANNELS.importAudioData, "take.wav", bytes, context],
      [IPC_CHANNELS.deleteStagedAsset, "assets/take.wav", context],
      [IPC_CHANNELS.exportMidi, "part.mid", bytes],
      [IPC_CHANNELS.exportSong, "mix.mp3", "mp3", bytes],
      [IPC_CHANNELS.exportWavStems, [{ fileName: "drums.wav", data: bytes }]],
      [IPC_CHANNELS.showLastExport],
      [IPC_CHANNELS.libraryListRoots],
      [IPC_CHANNELS.libraryAddRoot],
      [IPC_CHANNELS.libraryRemoveRoot, "/samples"],
      [IPC_CHANNELS.libraryListEntries, true],
      [IPC_CHANNELS.libraryReadFile, "12345678"],
      [IPC_CHANNELS.libraryImportEntry, "12345678", context],
      [IPC_CHANNELS.spliceStatus],
      [IPC_CHANNELS.spliceConnect],
      [IPC_CHANNELS.spliceCancelConnect],
      [IPC_CHANNELS.spliceDisconnect],
      [IPC_CHANNELS.spliceSearch, { query: "drums", page: 1 }],
      [IPC_CHANNELS.spliceOpenPage, "sound-1"],
      [IPC_CHANNELS.spliceImportSound, { id: "sound-1", name: "a.wav" }, context],
      [IPC_CHANNELS.chatLoad],
      [IPC_CHANNELS.chatSave, chat, 3],
      [IPC_CHANNELS.chatSaveCheckpoint, "m1", project],
      [IPC_CHANNELS.chatLoadCheckpoint, "m1"],
      [IPC_CHANNELS.menuSetHistoryState, history],
      [IPC_CHANNELS.closeResponse, true],
    ]);
  });

  it("wraps renderer subscriptions and removes the same listener", () => {
    const onMenu = vi.fn();
    const onOpened = vi.fn();
    const onDiscarded = vi.fn();
    const onSave = vi.fn();

    const unsubscribeMenu = api.app.onMenuCommand(onMenu);
    const unsubscribeOpened = api.app.onProjectOpened(onOpened);
    const unsubscribeDiscarded = api.app.onPreviewDiscardedByMain(onDiscarded);
    const unsubscribeSave = api.app.onSaveBeforeClose(onSave);

    const menuListener = listenerFor(IPC_CHANNELS.menuCommand);
    const openedListener = listenerFor(IPC_CHANNELS.projectOpened);
    const discardedListener = listenerFor(IPC_CHANNELS.previewDiscardedByMain);
    const saveListener = listenerFor(IPC_CHANNELS.requestSaveBeforeClose);

    const opened = { project: { id: "project-1" }, projectGeneration: 2 };
    menuListener({}, "save");
    openedListener({}, opened);
    discardedListener({}, { projectGeneration: 4 });
    saveListener();

    expect(onMenu).toHaveBeenCalledWith("save");
    expect(onOpened).toHaveBeenCalledWith(opened);
    expect(onDiscarded).toHaveBeenCalledWith({ projectGeneration: 4 });
    expect(onSave).toHaveBeenCalledOnce();

    unsubscribeMenu();
    unsubscribeOpened();
    unsubscribeDiscarded();
    unsubscribeSave();

    const onScan = vi.fn();
    const unsubscribeScan = api.library.onScanProgress(onScan);
    const scanListener = listenerFor(IPC_CHANNELS.libraryScanProgress);
    const scanProgress = { indexed: 2, found: 4, total: 8 };
    scanListener({}, scanProgress);
    expect(onScan).toHaveBeenCalledWith(scanProgress);
    unsubscribeScan();
    expect(removeListener).toHaveBeenCalledWith(
      IPC_CHANNELS.libraryScanProgress,
      scanListener,
    );

    expect(removeListener).toHaveBeenCalledWith(
      IPC_CHANNELS.menuCommand,
      menuListener,
    );
    expect(removeListener).toHaveBeenCalledWith(
      IPC_CHANNELS.projectOpened,
      openedListener,
    );
    expect(removeListener).toHaveBeenCalledWith(
      IPC_CHANNELS.previewDiscardedByMain,
      discardedListener,
    );
    expect(removeListener).toHaveBeenCalledWith(
      IPC_CHANNELS.requestSaveBeforeClose,
      saveListener,
    );
  });

  it("forwards MCP status, readiness, and tool results", async () => {
    const onToolCall = vi.fn();
    const response = {
      id: "11111111-1111-4111-8111-111111111111",
      ok: true as const,
      output: { ok: true },
    };

    await api.mcp.status();
    await api.mcp.setAllowed(false);
    await api.mcp.setReady(true);
    await api.mcp.complete(response);
    const unsubscribe = api.mcp.onToolCall(onToolCall);
    const toolListener = listenerFor(IPC_CHANNELS.mcpToolCall);
    const request = {
      id: response.id,
      name: "getProjectOverview",
      arguments: {},
    };
    toolListener({}, request);
    unsubscribe();

    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.mcpGetStatus);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.mcpSetAllowed, false);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.mcpSetReady, true);
    expect(invoke).toHaveBeenCalledWith(IPC_CHANNELS.mcpToolResult, response);
    expect(onToolCall).toHaveBeenCalledWith(request);
    expect(removeListener).toHaveBeenCalledWith(
      IPC_CHANNELS.mcpToolCall,
      toolListener,
    );
  });
});

function listenerFor(channel: string): (...args: unknown[]) => void {
  const call = on.mock.calls.find((entry) => entry[0] === channel);
  expect(call, channel).toBeTruthy();
  return call?.[1] as (...args: unknown[]) => void;
}
