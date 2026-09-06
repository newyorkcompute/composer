import { ipcMain } from "electron";

import { projectSchema } from "../../shared/project-file";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ProjectService } from "../project-service";
import { parseEditHistoryState, parseProjectDirtyState, parseConfirmDiscardOptions } from "./ipc-utils";
import type { MainAppState } from "./types";
import type { TrustedWindow } from "./trusted-window";

export function registerProjectIpcHandlers(
  trustedWindow: TrustedWindow,
  service: ProjectService,
  appState: MainAppState,
  rebuildApplicationMenu: () => Promise<void>,
  dialogError: (title: string, detail: string) => Promise<void>,
  syncEditHistoryMenuState: () => void,
): void {
  ipcMain.handle(IPC_CHANNELS.projectOpen, async (event) => {
    try {
      const result = await service.open(trustedWindow(event));
      if (result) {
        appState.projectContentDirty = false;
        appState.previewActive = false;
        appState.dirtyProjectGeneration = result.projectGeneration;
        await rebuildApplicationMenu();
      }
      return result;
    } catch (error) {
      await dialogError(
        "Could not open project",
        error instanceof Error ? error.message : "The project is invalid.",
      );
      return null;
    }
  });
  ipcMain.handle(IPC_CHANNELS.projectSave, async (event, input: unknown) => {
    const project = projectSchema.parse(input);
    const result = await service.save(trustedWindow(event), project);
    if (result) {
      appState.projectContentDirty = false;
      appState.dirtyProjectGeneration = service.getGeneration().projectGeneration;
      await rebuildApplicationMenu();
    }
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectSaveAs, async (event, input: unknown) => {
    const project = projectSchema.parse(input);
    const result = await service.saveAs(trustedWindow(event), project);
    if (result) {
      appState.projectContentDirty = false;
      appState.dirtyProjectGeneration = service.getGeneration().projectGeneration;
      await rebuildApplicationMenu();
    }
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectStartNew, async (event) => {
    trustedWindow(event);
    const result = await service.startNew();
    appState.projectContentDirty = false;
    appState.previewActive = false;
    appState.dirtyProjectGeneration = result.projectGeneration;
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectGetGeneration, (event) => {
    trustedWindow(event);
    return service.getGeneration();
  });
  ipcMain.handle(IPC_CHANNELS.projectAutosave, async (event, input: unknown) => {
    trustedWindow(event);
    await service.autosave(projectSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.projectRecovery, async (event) => {
    return service.loadRecovery(trustedWindow(event));
  });
  ipcMain.handle(IPC_CHANNELS.projectSetDirty, (event, dirty: unknown) => {
    trustedWindow(event);
    const state = parseProjectDirtyState(dirty);
    if (state.projectGeneration < appState.dirtyProjectGeneration) return;
    if (
      state.projectGeneration === appState.dirtyProjectGeneration &&
      state.sequence <= appState.dirtySequence
    ) {
      return;
    }
    appState.projectContentDirty = state.contentDirty;
    appState.previewActive = state.previewActive;
    appState.dirtyProjectGeneration = state.projectGeneration;
    appState.dirtySequence = state.sequence;
  });
  ipcMain.handle(
    IPC_CHANNELS.projectSyncPreviewManifest,
    async (event, manifest: unknown, syncToken: unknown) => {
      trustedWindow(event);
      if (typeof syncToken !== "number" || !Number.isInteger(syncToken)) {
        throw new Error("Invalid preview manifest sync token.");
      }
      await service.syncPreviewManifest(manifest, syncToken);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectClearPreviewManifest,
    async (event, syncToken: unknown) => {
      trustedWindow(event);
      if (typeof syncToken !== "number" || !Number.isInteger(syncToken)) {
        throw new Error("Invalid preview manifest sync token.");
      }
      await service.clearPreviewManifest(syncToken);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRejectPreviewManifest,
    async (event, projectGeneration: unknown) => {
      trustedWindow(event);
      if (
        typeof projectGeneration !== "number" ||
        !Number.isInteger(projectGeneration) ||
        projectGeneration < 1
      ) {
        throw new Error("Invalid project generation.");
      }
      return service.rejectPreviewManifest(projectGeneration);
    },
  );
  ipcMain.handle(IPC_CHANNELS.menuSetHistoryState, (event, input: unknown) => {
    trustedWindow(event);
    const state = parseEditHistoryState(input);
    appState.menuCanUndo = state.canUndo;
    appState.menuCanRedo = state.canRedo;
    syncEditHistoryMenuState();
  });
  ipcMain.handle(IPC_CHANNELS.projectConfirmDiscard, (event, options: unknown) => {
    const parsed =
      options === undefined
        ? undefined
        : parseConfirmDiscardOptions(options);
    return service.confirmDiscard(trustedWindow(event), parsed);
  });
}
