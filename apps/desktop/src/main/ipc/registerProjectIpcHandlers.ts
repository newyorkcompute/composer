import { ipcMain } from "electron";

import { projectSchema } from "../../shared/project-file";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ProjectService } from "../project-service";
import { parseEditHistoryState } from "./ipc-utils";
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
        appState.projectDirty = false;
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
      appState.projectDirty = false;
      await rebuildApplicationMenu();
    }
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectSaveAs, async (event, input: unknown) => {
    const project = projectSchema.parse(input);
    const result = await service.saveAs(trustedWindow(event), project);
    if (result) {
      appState.projectDirty = false;
      await rebuildApplicationMenu();
    }
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectStartNew, async (event) => {
    trustedWindow(event);
    const result = await service.startNew();
    appState.projectDirty = false;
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
    if (typeof dirty !== "boolean") throw new Error("Invalid dirty state.");
    appState.projectDirty = dirty;
  });
  ipcMain.handle(IPC_CHANNELS.menuSetHistoryState, (event, input: unknown) => {
    trustedWindow(event);
    const state = parseEditHistoryState(input);
    appState.menuCanUndo = state.canUndo;
    appState.menuCanRedo = state.canRedo;
    syncEditHistoryMenuState();
  });
  ipcMain.handle(IPC_CHANNELS.projectConfirmDiscard, (event) => {
    return service.confirmDiscard(trustedWindow(event));
  });
}
