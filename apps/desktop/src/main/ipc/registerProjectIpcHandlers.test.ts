import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { ProjectWindowState } from "../project-window";
import {
  fakeProjectWindow,
  handlers,
  invoke,
  rejectUntrusted,
} from "../../test/ipc-handlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const PROJECT = {
  id: "project-1",
  name: "Sketch",
  tempo: 120,
  key: "C",
  scale: "major",
  timeSignature: { beatsPerBar: 4, beatUnit: 4 },
  lengthBars: 8,
  masterVolume: 0.8,
  masterInserts: [],
  masterAutomation: [],
  groups: [],
  sharedEffects: [],
  tracks: [],
  sections: [],
  selection: {
    trackIds: [],
    clipIds: [],
    noteIds: [],
    barRange: null,
  },
};

const DIRTY = {
  contentDirty: true,
  previewActive: false,
  projectGeneration: 2,
  sequence: 1,
};

const mainWindow = { id: "main" };
const trustedWindow = vi.fn();
const open = vi.fn();
const save = vi.fn();
const saveAs = vi.fn();
const startNew = vi.fn();
const getGeneration = vi.fn();
const autosave = vi.fn();
const loadRecovery = vi.fn();
const setViewState = vi.fn();
const syncPreviewManifest = vi.fn();
const clearPreviewManifest = vi.fn();
const rejectPreviewManifest = vi.fn();
const confirmDiscard = vi.fn();
const dropRecovery = vi.fn();
const rebuildApplicationMenu = vi.fn();
const dialogError = vi.fn();
const syncEditHistoryMenuState = vi.fn();

let appState: ProjectWindowState;

describe("registerProjectIpcHandlers", () => {
  beforeEach(async () => {
    handlers.clear();
    vi.clearAllMocks();
    const { window } = fakeProjectWindow(
      {
        projectService: {
          open,
          save,
          saveAs,
          startNew,
          getGeneration,
          autosave,
          dropRecovery,
          loadRecovery,
          setViewState,
          syncPreviewManifest,
          clearPreviewManifest,
          rejectPreviewManifest,
          confirmDiscard,
        },
      },
      { browserWindow: mainWindow, showError: dialogError },
    );
    trustedWindow.mockReturnValue(window);
    appState = window.state;
    getGeneration.mockReturnValue({ projectGeneration: 6 });
    dialogError.mockResolvedValue(undefined);
    rebuildApplicationMenu.mockResolvedValue(undefined);

    const { registerProjectIpcHandlers } = await import(
      "./registerProjectIpcHandlers"
    );
    registerProjectIpcHandlers(
      trustedWindow,
      rebuildApplicationMenu,
      syncEditHistoryMenuState,
    );
  });

  it("hands over an opened project even when the menu can't be rebuilt", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    const opened = { project: PROJECT, projectGeneration: 7 };
    open.mockResolvedValue(opened);
    rebuildApplicationMenu.mockRejectedValue(new Error("no backups folder"));
    expect(await invoke(IPC_CHANNELS.projectOpen)).toEqual(opened);
    expect(dialogError).not.toHaveBeenCalled();
  });

  it("opens nothing for an untrusted page", async () => {
    appState.projectContentDirty = true;
    rejectUntrusted(trustedWindow);

    await expect(invoke(IPC_CHANNELS.projectOpen)).rejects.toThrow(/untrusted renderer/i);

    expect(open).not.toHaveBeenCalled();
    expect(appState.projectContentDirty).toBe(true);
    expect(rebuildApplicationMenu).not.toHaveBeenCalled();
  });

  it("clears session flags after a project opens", async () => {
    appState.projectContentDirty = true;
    appState.previewActive = true;
    appState.previewActiveSuppressed = true;
    const opened = { project: PROJECT, projectGeneration: 8 };
    open.mockResolvedValue(opened);

    await expect(invoke(IPC_CHANNELS.projectOpen)).resolves.toEqual(opened);

    expect(open).toHaveBeenCalledWith(mainWindow);
    expect(appState).toMatchObject({
      projectContentDirty: false,
      previewActive: false,
      previewActiveSuppressed: false,
      dirtyProjectGeneration: 8,
    });
    expect(rebuildApplicationMenu).toHaveBeenCalledOnce();
  });

  it("leaves session flags alone when open is cancelled", async () => {
    appState.projectContentDirty = true;
    open.mockResolvedValue(null);

    await expect(invoke(IPC_CHANNELS.projectOpen)).resolves.toBeNull();

    expect(appState.projectContentDirty).toBe(true);
    expect(rebuildApplicationMenu).not.toHaveBeenCalled();
    expect(dialogError).not.toHaveBeenCalled();
  });

  it("explains an unreadable project file and returns null", async () => {
    open.mockRejectedValue(new Error("Unexpected token"));

    await expect(invoke(IPC_CHANNELS.projectOpen)).resolves.toBeNull();

    expect(dialogError).toHaveBeenCalledWith(
      "Could not open project",
      expect.stringMatching(/damaged, or a newer version/),
    );
    expect(rebuildApplicationMenu).not.toHaveBeenCalled();
  });

  it.each([
    [IPC_CHANNELS.projectSave, save],
    [IPC_CHANNELS.projectSaveAs, saveAs],
  ])("says so when %s fails, and keeps the changes unsaved", async (channel, method) => {
    appState.projectContentDirty = true;
    method.mockRejectedValue(Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }));

    await expect(invoke(channel, PROJECT)).resolves.toBeNull();

    expect(dialogError).toHaveBeenCalledWith(
      "Could not save project",
      expect.stringMatching(/disk is full/i),
    );
    expect(appState.projectContentDirty).toBe(true);
  });

  it("saves a parsed project and leaves it to the page to say what is still unsaved", async () => {
    appState.projectContentDirty = true;
    save.mockResolvedValue({ saved: true });

    await expect(invoke(IPC_CHANNELS.projectSave, PROJECT)).resolves.toEqual({
      saved: true,
    });

    expect(save).toHaveBeenCalledWith(mainWindow, PROJECT);
    expect(appState.projectContentDirty).toBe(true);
    expect(rebuildApplicationMenu).toHaveBeenCalledOnce();
  });

  it("keeps the dirty flag when save is cancelled", async () => {
    appState.projectContentDirty = true;
    save.mockResolvedValue(null);

    await expect(invoke(IPC_CHANNELS.projectSave, PROJECT)).resolves.toBeNull();

    expect(appState.projectContentDirty).toBe(true);
    expect(rebuildApplicationMenu).not.toHaveBeenCalled();
  });

  it("reports an invalid project instead of saving it", async () => {
    await expect(
      invoke(IPC_CHANNELS.projectSave, { name: "missing fields" }),
    ).resolves.toBeNull();
    expect(dialogError).toHaveBeenCalledWith("Could not save project", expect.any(String));
    expect(save).not.toHaveBeenCalled();
  });

  it("save-as treats the session flags as save does", async () => {
    appState.projectContentDirty = true;
    saveAs.mockResolvedValue({ saved: true });

    await expect(invoke(IPC_CHANNELS.projectSaveAs, PROJECT)).resolves.toEqual({
      saved: true,
    });

    expect(saveAs).toHaveBeenCalledWith(mainWindow, PROJECT);
    expect(appState.projectContentDirty).toBe(true);
    expect(rebuildApplicationMenu).toHaveBeenCalledOnce();
  });

  it("resets preview session state when starting a new project", async () => {
    appState.projectContentDirty = true;
    appState.previewActive = true;
    appState.previewActiveSuppressed = true;
    startNew.mockResolvedValue({ projectGeneration: 9 });

    await expect(invoke(IPC_CHANNELS.projectStartNew)).resolves.toEqual({
      projectGeneration: 9,
    });

    expect(startNew).toHaveBeenCalledOnce();
    expect(appState).toMatchObject({
      projectContentDirty: false,
      previewActive: false,
      previewActiveSuppressed: false,
      dirtyProjectGeneration: 9,
    });
  });

  it("starts over with the unsaved state when a page loads", async () => {
    Object.assign(appState, { projectContentDirty: true, dirtyProjectGeneration: 6, dirtySequence: 12 });

    await invoke(IPC_CHANNELS.projectGetGeneration);
    expect(appState.projectContentDirty).toBe(false);

    await invoke(IPC_CHANNELS.projectSetDirty, { ...DIRTY, projectGeneration: 6, sequence: 1 });
    expect(appState.projectContentDirty).toBe(true);
  });

  it("returns the current project generation", async () => {
    await expect(invoke(IPC_CHANNELS.projectGetGeneration)).resolves.toEqual({
      projectGeneration: 6,
    });
  });

  it("autosaves a parsed project", async () => {
    autosave.mockResolvedValue({ isInProject: true, hasNewVersion: false });

    await expect(
      invoke(IPC_CHANNELS.projectAutosave, { ...PROJECT, extra: "drop me" }, 6),
    ).resolves.toEqual({ isInProject: true });

    expect(autosave).toHaveBeenCalledWith(PROJECT, 6);
    expect(rebuildApplicationMenu).not.toHaveBeenCalled();
  });

  it("lists a version that an autosave kept", async () => {
    autosave.mockResolvedValue({ isInProject: true, hasNewVersion: true });

    await invoke(IPC_CHANNELS.projectAutosave, PROJECT, 6);

    expect(rebuildApplicationMenu).toHaveBeenCalledOnce();
  });

  it("rejects an invalid autosave payload", async () => {
    await expect(invoke(IPC_CHANNELS.projectAutosave, null)).rejects.toBeInstanceOf(
      ZodError,
    );
    expect(autosave).not.toHaveBeenCalled();
  });

  it("loads recovery for the trusted window", async () => {
    const recovered = { project: PROJECT, projectGeneration: 2 };
    loadRecovery.mockResolvedValue(recovered);

    await expect(invoke(IPC_CHANNELS.projectRecovery)).resolves.toEqual(
      recovered,
    );
    expect(loadRecovery).toHaveBeenCalledWith(mainWindow);
  });

  it("applies a newer dirty-state update and ignores a stale one", async () => {
    await invoke(IPC_CHANNELS.projectSetDirty, DIRTY);

    expect(appState).toMatchObject({
      projectContentDirty: true,
      previewActive: false,
      dirtyProjectGeneration: 2,
      dirtySequence: 1,
    });

    await invoke(IPC_CHANNELS.projectSetDirty, {
      ...DIRTY,
      contentDirty: false,
      sequence: 1,
    });

    expect(appState.projectContentDirty).toBe(true);
    expect(appState.dirtySequence).toBe(1);
  });

  it("rejects an invalid dirty-state payload", async () => {
    await expect(
      invoke(IPC_CHANNELS.projectSetDirty, { contentDirty: true }),
    ).rejects.toThrow(/invalid dirty state/i);
  });

  it("drops the recovery copy once changes are undone, but not when a page starts", async () => {
    await invoke(IPC_CHANNELS.projectSetDirty, { ...DIRTY, contentDirty: false });
    expect(dropRecovery).not.toHaveBeenCalled();

    await invoke(IPC_CHANNELS.projectSetDirty, { ...DIRTY, sequence: 2 });
    expect(dropRecovery).not.toHaveBeenCalled();

    await invoke(IPC_CHANNELS.projectSetDirty, { ...DIRTY, contentDirty: false, sequence: 3 });
    expect(dropRecovery).toHaveBeenCalledOnce();
  });

  it("saves view state only with a valid shape and generation", async () => {
    await invoke(IPC_CHANNELS.projectSetViewState, { browserOpen: false, snapMode: "1/16" }, 3);
    expect(setViewState).toHaveBeenCalledExactlyOnceWith({ browserOpen: false, snapMode: "1/16" }, 3);

    setViewState.mockClear();
    await expect(
      invoke(IPC_CHANNELS.projectSetViewState, { browserOpen: "no" }, 3),
    ).rejects.toThrow(ZodError);
    await expect(
      invoke(IPC_CHANNELS.projectSetViewState, { browserOpen: false, snapMode: "1/16" }, 0),
    ).rejects.toThrow(/invalid project generation/i);
    expect(setViewState).not.toHaveBeenCalled();
    expect(appState.projectContentDirty).toBe(false);
  });

  it("syncs a preview manifest only with an integer token", async () => {
    const manifest = { projectGeneration: 2, assets: ["assets/a.wav"] };
    syncPreviewManifest.mockResolvedValue(undefined);

    await expect(
      invoke(IPC_CHANNELS.projectSyncPreviewManifest, manifest, 4),
    ).resolves.toBeUndefined();
    expect(syncPreviewManifest).toHaveBeenCalledWith(manifest, 4);

    syncPreviewManifest.mockClear();
    await expect(
      invoke(IPC_CHANNELS.projectSyncPreviewManifest, manifest, 1.5),
    ).rejects.toThrow(/invalid preview manifest sync token/i);
    await expect(
      invoke(IPC_CHANNELS.projectSyncPreviewManifest, manifest, "4"),
    ).rejects.toThrow(/invalid preview manifest sync token/i);
    expect(syncPreviewManifest).not.toHaveBeenCalled();
  });

  it("clears a preview manifest only with an integer token", async () => {
    clearPreviewManifest.mockResolvedValue(undefined);

    await invoke(IPC_CHANNELS.projectClearPreviewManifest, 3);
    expect(clearPreviewManifest).toHaveBeenCalledWith(3);

    clearPreviewManifest.mockClear();
    await expect(
      invoke(IPC_CHANNELS.projectClearPreviewManifest, Number.NaN),
    ).rejects.toThrow(/invalid preview manifest sync token/i);
    expect(clearPreviewManifest).not.toHaveBeenCalled();
  });

  it("rejects a preview manifest only for a positive integer generation", async () => {
    const removed = { deleted: ["assets/a.wav"], failures: [] };
    rejectPreviewManifest.mockResolvedValue(removed);

    await expect(
      invoke(IPC_CHANNELS.projectRejectPreviewManifest, 3),
    ).resolves.toEqual(removed);
    expect(rejectPreviewManifest).toHaveBeenCalledWith(3);

    rejectPreviewManifest.mockClear();
    await expect(
      invoke(IPC_CHANNELS.projectRejectPreviewManifest, 0),
    ).rejects.toThrow(/invalid project generation/i);
    await expect(
      invoke(IPC_CHANNELS.projectRejectPreviewManifest, 1.2),
    ).rejects.toThrow(/invalid project generation/i);
    expect(rejectPreviewManifest).not.toHaveBeenCalled();
  });

  it("stores edit-history menu flags from a valid payload", async () => {
    await invoke(IPC_CHANNELS.menuSetHistoryState, {
      canUndo: true,
      canRedo: false,
    });

    expect(appState.menuCanUndo).toBe(true);
    expect(appState.menuCanRedo).toBe(false);
    expect(syncEditHistoryMenuState).toHaveBeenCalledOnce();
  });

  it("rejects an invalid edit-history payload before touching the menu", async () => {
    expect(() =>
      handlers.get(IPC_CHANNELS.menuSetHistoryState)?.({}, { canUndo: true }),
    ).toThrow(/invalid edit history state/i);
    expect(syncEditHistoryMenuState).not.toHaveBeenCalled();
    expect(appState.menuCanUndo).toBe(false);
  });

  it("confirms discard with parsed options", async () => {
    confirmDiscard.mockResolvedValue(true);

    await expect(
      invoke(IPC_CHANNELS.projectConfirmDiscard, {
        hasUnsavedContent: true,
        hasActivePreview: false,
        projectGeneration: 3,
        extra: true,
      }),
    ).resolves.toBe(true);

    expect(confirmDiscard).toHaveBeenCalledWith(mainWindow, {
      hasUnsavedContent: true,
      hasActivePreview: false,
      projectGeneration: 3,
    });
  });

  it("confirms discard when the renderer omits options", async () => {
    confirmDiscard.mockResolvedValue(false);

    await expect(invoke(IPC_CHANNELS.projectConfirmDiscard)).resolves.toBe(
      false,
    );
    expect(confirmDiscard).toHaveBeenCalledWith(mainWindow, undefined);
  });

  it("rejects invalid discard options", async () => {
    expect(() =>
      handlers.get(IPC_CHANNELS.projectConfirmDiscard)?.({}, {
        hasUnsavedContent: "yes",
      }),
    ).toThrow(/invalid discard confirmation options/i);
    expect(confirmDiscard).not.toHaveBeenCalled();
  });

  it("rejects untrusted project invocations before calling services", async () => {
    rejectUntrusted(trustedWindow);
    const cases: Array<[string, unknown[]]> = [
      [IPC_CHANNELS.projectSave, [PROJECT]],
      [IPC_CHANNELS.projectSaveAs, [PROJECT]],
      [IPC_CHANNELS.projectStartNew, []],
      [IPC_CHANNELS.projectGetGeneration, []],
      [IPC_CHANNELS.projectAutosave, [PROJECT]],
      [IPC_CHANNELS.projectRecovery, []],
      [IPC_CHANNELS.projectSetDirty, [DIRTY]],
      [IPC_CHANNELS.projectSetViewState, [{ browserOpen: false, snapMode: "1/16" }, 1]],
      [IPC_CHANNELS.projectSyncPreviewManifest, [{}, 1]],
      [IPC_CHANNELS.projectClearPreviewManifest, [1]],
      [IPC_CHANNELS.projectRejectPreviewManifest, [1]],
      [
        IPC_CHANNELS.menuSetHistoryState,
        [{ canUndo: true, canRedo: true }],
      ],
      [IPC_CHANNELS.projectConfirmDiscard, []],
    ];

    for (const [channel, args] of cases) {
      await expect(invoke(channel, ...args), channel).rejects.toThrow(
        /untrusted renderer/i,
      );
    }

    expect(save).not.toHaveBeenCalled();
    expect(saveAs).not.toHaveBeenCalled();
    expect(startNew).not.toHaveBeenCalled();
    expect(getGeneration).not.toHaveBeenCalled();
    expect(autosave).not.toHaveBeenCalled();
    expect(loadRecovery).not.toHaveBeenCalled();
    expect(syncPreviewManifest).not.toHaveBeenCalled();
    expect(setViewState).not.toHaveBeenCalled();
    expect(clearPreviewManifest).not.toHaveBeenCalled();
    expect(rejectPreviewManifest).not.toHaveBeenCalled();
    expect(confirmDiscard).not.toHaveBeenCalled();
    expect(syncEditHistoryMenuState).not.toHaveBeenCalled();
    expect(rebuildApplicationMenu).not.toHaveBeenCalled();
  });
});
