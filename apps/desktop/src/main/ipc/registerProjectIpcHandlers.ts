import { ipcMain } from "electron";

import { projectSchema } from "@composer/song/project-file";
import { projectViewStateSchema } from "../../shared/project-view-state";
import { IPC_CHANNELS, type OpenProjectResult, type SaveProjectResult } from "../../shared/ipc";
import {
  fileErrorMessage,
  projectOpenErrorMessage,
  withReadableFileErrors,
} from "../file-error-message";
import { ProjectOpenElsewhereError } from "../project-service";
import type { ProjectWindow } from "../project-window";
import { parseEditHistoryState, parseConfirmDiscardOptions } from "./ipc-utils";
import { applyProjectDirtyState, markProjectOpened } from "./project-dirty-state";
import type { TrustedWindow } from "./trusted-window";

function parseProjectGeneration(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new Error("Invalid project generation.");
  }
  return value;
}

export function registerProjectIpcHandlers(
  trustedWindow: TrustedWindow,
  rebuildApplicationMenu: () => Promise<void>,
  syncEditHistoryMenuState: () => void,
): void {
  const handleOpen = (
    channel: string,
    open: (window: ProjectWindow) => Promise<OpenProjectResult | null>,
  ) => {
    ipcMain.handle(channel, async (event) => {
      const window = trustedWindow(event);
      try {
        const result = await open(window);
        if (result) {
          markProjectOpened(window.state, result.projectGeneration);
          // The project is open by now. If this threw, the window would keep the old song, and
          // the next save would write it over this project.
          await rebuildApplicationMenu().catch(console.error);
        }
        return result;
      } catch (error) {
        await window.showError(
          "Could not open project",
          projectOpenErrorMessage(error),
        );
        return null;
      }
    });
  };
  handleOpen(IPC_CHANNELS.projectOpen, ({ browserWindow, services }) =>
    services.projectService.open(browserWindow),
  );
  handleOpen(IPC_CHANNELS.projectOpenLast, async ({ services }) => {
    const last = await services.projectService.lastOther();
    return last ? services.projectService.openPath(last.filePath) : null;
  });
  ipcMain.handle(IPC_CHANNELS.projectGetLastName, async (event) => {
    const last = await trustedWindow(event).services.projectService.lastOther();
    return last?.name ?? null;
  });
  const handleSave = (channel: string, method: "save" | "saveAs") => {
    ipcMain.handle(channel, async (event, input: unknown) => {
      const window = trustedWindow(event);
      let result: SaveProjectResult | null;
      try {
        result = await window.services.projectService[method](
          window.browserWindow,
          projectSchema.parse(input),
        );
      } catch (error) {
        console.error("Could not save Composer project:", error);
        await window.showError(
          "Could not save project",
          error instanceof ProjectOpenElsewhereError
            ? error.message
            : (fileErrorMessage(error, "save") ??
                "Your changes are still open. Choose File > Save As… and pick another folder."),
        );
        return null;
      }
      // The page reports what is still unsaved: the song can change during a save.
      if (result) await rebuildApplicationMenu();
      return result;
    });
  };
  handleSave(IPC_CHANNELS.projectSave, "save");
  handleSave(IPC_CHANNELS.projectSaveAs, "saveAs");
  ipcMain.handle(IPC_CHANNELS.projectStartNew, async (event) => {
    const { services, state } = trustedWindow(event);
    const result = await services.projectService.startNew();
    markProjectOpened(state, result.projectGeneration);
    // The menu lists the versions of the open project.
    await rebuildApplicationMenu();
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectGetGeneration, (event) => {
    const { services, state } = trustedWindow(event);
    // Only a page that just loaded asks. It has no changes yet and counts from 1 again.
    state.projectContentDirty = false;
    state.previewActive = false;
    state.previewActiveSuppressed = false;
    state.dirtySequence = 0;
    return services.projectService.getGeneration();
  });
  ipcMain.handle(IPC_CHANNELS.projectAutosave, async (event, input: unknown, projectGeneration: unknown) => {
    const { projectService } = trustedWindow(event).services;
    const project = projectSchema.parse(input);
    const { isInProject, hasNewVersion } = await withReadableFileErrors("save", () =>
      projectService.autosave(project, parseProjectGeneration(projectGeneration)),
    );
    if (hasNewVersion) await rebuildApplicationMenu();
    return { isInProject };
  });
  ipcMain.handle(IPC_CHANNELS.projectRecovery, async (event) => {
    const { browserWindow, services } = trustedWindow(event);
    const opened = await services.projectService.loadRecovery(browserWindow);
    if (opened) await rebuildApplicationMenu();
    return opened;
  });
  ipcMain.handle(IPC_CHANNELS.projectSetDirty, async (event, dirty: unknown) => {
    const { services, state } = trustedWindow(event);
    const wasDirty = state.projectContentDirty;
    applyProjectDirtyState(state, dirty);
    if (wasDirty && !state.projectContentDirty) await services.projectService.dropRecovery();
  });
  ipcMain.handle(
    IPC_CHANNELS.projectSetViewState,
    async (event, viewState: unknown, projectGeneration: unknown) => {
      const { projectService } = trustedWindow(event).services;
      await projectService.setViewState(
        projectViewStateSchema.parse(viewState),
        parseProjectGeneration(projectGeneration),
      );
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectSyncPreviewManifest,
    async (event, manifest: unknown, syncToken: unknown) => {
      const { projectService } = trustedWindow(event).services;
      if (typeof syncToken !== "number" || !Number.isInteger(syncToken)) {
        throw new Error("Invalid preview manifest sync token.");
      }
      await projectService.syncPreviewManifest(manifest, syncToken);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectClearPreviewManifest,
    async (event, syncToken: unknown) => {
      const { projectService } = trustedWindow(event).services;
      if (typeof syncToken !== "number" || !Number.isInteger(syncToken)) {
        throw new Error("Invalid preview manifest sync token.");
      }
      await projectService.clearPreviewManifest(syncToken);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.projectRejectPreviewManifest,
    async (event, projectGeneration: unknown) => {
      const { projectService } = trustedWindow(event).services;
      return projectService.rejectPreviewManifest(
        parseProjectGeneration(projectGeneration),
      );
    },
  );
  ipcMain.handle(IPC_CHANNELS.menuSetHistoryState, (event, input: unknown) => {
    const { state } = trustedWindow(event);
    const { canUndo, canRedo } = parseEditHistoryState(input);
    state.menuCanUndo = canUndo;
    state.menuCanRedo = canRedo;
    syncEditHistoryMenuState();
  });
  ipcMain.handle(IPC_CHANNELS.projectConfirmDiscard, (event, options: unknown) => {
    const parsed =
      options === undefined
        ? undefined
        : parseConfirmDiscardOptions(options);
    const { browserWindow, services } = trustedWindow(event);
    return services.projectService.confirmDiscard(browserWindow, parsed);
  });
}
