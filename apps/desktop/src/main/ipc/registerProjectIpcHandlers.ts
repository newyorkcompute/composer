import { ipcMain } from "electron";

import { projectSchema } from "../../shared/project-file";
import { projectViewStateSchema } from "../../shared/project-view-state";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ProjectService } from "../project-service";
import { parseEditHistoryState, parseConfirmDiscardOptions } from "./ipc-utils";
import { applyProjectDirtyState } from "./project-dirty-state";
import type { MainAppState } from "./types";
import type { TrustedWindow } from "./trusted-window";

function parseProjectGeneration(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new Error("Invalid project generation.");
  }
  return value;
}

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
        appState.previewActiveSuppressed = false;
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
    appState.previewActiveSuppressed = false;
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
    applyProjectDirtyState(appState, dirty);
  });
  ipcMain.handle(
    IPC_CHANNELS.projectSetViewState,
    async (event, viewState: unknown, projectGeneration: unknown) => {
      trustedWindow(event);
      await service.setViewState(
        projectViewStateSchema.parse(viewState),
        parseProjectGeneration(projectGeneration),
      );
    },
  );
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
      return service.rejectPreviewManifest(
        parseProjectGeneration(projectGeneration),
      );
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
