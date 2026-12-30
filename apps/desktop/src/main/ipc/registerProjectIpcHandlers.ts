import { ipcMain, type BrowserWindow } from "electron";

import { projectSchema } from "@composer/song/project-file";
import { projectViewStateSchema } from "../../shared/project-view-state";
import { IPC_CHANNELS, type OpenProjectResult, type SaveProjectResult } from "../../shared/ipc";
import {
  fileErrorMessage,
  projectOpenErrorMessage,
  withReadableFileErrors,
} from "../file-error-message";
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
  const handleOpen = (
    channel: string,
    open: (window: BrowserWindow) => Promise<OpenProjectResult | null>,
  ) => {
    ipcMain.handle(channel, async (event) => {
      try {
        const result = await open(trustedWindow(event));
        if (result) {
          appState.projectContentDirty = false;
          appState.previewActive = false;
          appState.previewActiveSuppressed = false;
          appState.dirtyProjectGeneration = result.projectGeneration;
          // The project is open by now. If this threw, the window would keep the old song, and
          // the next save would write it over this project.
          await rebuildApplicationMenu().catch(console.error);
        }
        return result;
      } catch (error) {
        await dialogError(
          "Could not open project",
          projectOpenErrorMessage(error),
        );
        return null;
      }
    });
  };
  handleOpen(IPC_CHANNELS.projectOpen, (window) => service.open(window));
  handleOpen(IPC_CHANNELS.projectOpenLast, async () => {
    const last = await service.lastOther();
    return last ? service.openPath(last.filePath) : null;
  });
  ipcMain.handle(IPC_CHANNELS.projectGetLastName, async (event) => {
    trustedWindow(event);
    const last = await service.lastOther();
    return last?.name ?? null;
  });
  const handleSave = (channel: string, save: ProjectService["save"]) => {
    ipcMain.handle(channel, async (event, input: unknown) => {
      const window = trustedWindow(event);
      let result: SaveProjectResult | null;
      try {
        result = await save(window, projectSchema.parse(input));
      } catch (error) {
        console.error("Could not save Composer project:", error);
        await dialogError(
          "Could not save project",
          fileErrorMessage(error, "save") ??
            "Your changes are still open. Choose File > Save As… and pick another folder.",
        );
        return null;
      }
      // The page reports what is still unsaved: the song can change during a save.
      if (result) await rebuildApplicationMenu();
      return result;
    });
  };
  handleSave(IPC_CHANNELS.projectSave, (window, project) => service.save(window, project));
  handleSave(IPC_CHANNELS.projectSaveAs, (window, project) => service.saveAs(window, project));
  ipcMain.handle(IPC_CHANNELS.projectStartNew, async (event) => {
    trustedWindow(event);
    const result = await service.startNew();
    appState.projectContentDirty = false;
    appState.previewActive = false;
    appState.previewActiveSuppressed = false;
    appState.dirtyProjectGeneration = result.projectGeneration;
    // The menu lists the versions of the open project.
    await rebuildApplicationMenu();
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectGetGeneration, (event) => {
    trustedWindow(event);
    // Only a page that just loaded asks. It has no changes yet and counts from 1 again.
    appState.projectContentDirty = false;
    appState.previewActive = false;
    appState.previewActiveSuppressed = false;
    appState.dirtySequence = 0;
    return service.getGeneration();
  });
  ipcMain.handle(IPC_CHANNELS.projectAutosave, async (event, input: unknown, projectGeneration: unknown) => {
    trustedWindow(event);
    const project = projectSchema.parse(input);
    const { isInProject, hasNewVersion } = await withReadableFileErrors("save", () =>
      service.autosave(project, parseProjectGeneration(projectGeneration)),
    );
    if (hasNewVersion) await rebuildApplicationMenu();
    return { isInProject };
  });
  ipcMain.handle(IPC_CHANNELS.projectRecovery, async (event) => {
    const opened = await service.loadRecovery(trustedWindow(event));
    if (opened) await rebuildApplicationMenu();
    return opened;
  });
  ipcMain.handle(IPC_CHANNELS.projectSetDirty, async (event, dirty: unknown) => {
    trustedWindow(event);
    const wasDirty = appState.projectContentDirty;
    applyProjectDirtyState(appState, dirty);
    if (wasDirty && !appState.projectContentDirty) await service.dropRecovery();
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
