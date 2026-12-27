import type { BrowserWindow } from "electron";

import type {
  OpenProjectResult,
  PreviewDiscardedByMainEvent,
} from "../shared/ipc";
import { projectOpenErrorMessage } from "./file-error-message";
import type { PendingChanges } from "./pending-changes";
import type { ProjectService } from "./project-service";
import type { MainAppState } from "./ipc/types";

export interface OpenRecentProjectDeps {
  mainWindow: BrowserWindow;
  projectService: ProjectService;
  appState: MainAppState;
  pendingChanges: Pick<PendingChanges, "save">;
  filePath: string;
  notifyPreviewDiscarded: (event: PreviewDiscardedByMainEvent) => void;
  notifyProjectOpened: (result: OpenProjectResult) => void;
  dialogError: (title: string, detail: string) => Promise<void>;
}

export function markPreviewDiscardedOnMain(appState: MainAppState): void {
  appState.previewActive = false;
  appState.previewActiveSuppressed = true;
}

export async function openRecentProject(
  deps: OpenRecentProjectDeps,
): Promise<boolean> {
  const {
    mainWindow,
    projectService,
    appState,
    pendingChanges,
    filePath,
    notifyPreviewDiscarded,
    notifyProjectOpened,
    dialogError,
  } = deps;

  const hadActivePreview = appState.previewActive;
  const hadUnsavedContent =
    appState.projectContentDirty && !(await pendingChanges.save());

  if (hadUnsavedContent || hadActivePreview) {
    const confirmed = await projectService.confirmDiscard(mainWindow, {
      hasUnsavedContent: hadUnsavedContent,
      hasActivePreview: hadActivePreview,
      projectGeneration: projectService.getGeneration().projectGeneration,
    });
    if (!confirmed) return false;

    if (hadActivePreview) {
      notifyPreviewDiscarded({
        projectGeneration: projectService.getGeneration().projectGeneration,
      });
      markPreviewDiscardedOnMain(appState);
    }
  }

  try {
    const opened = await projectService.openPath(filePath);
    appState.projectContentDirty = false;
    appState.previewActive = false;
    appState.previewActiveSuppressed = false;
    appState.dirtyProjectGeneration = opened.projectGeneration;
    notifyProjectOpened(opened);
    return true;
  } catch (error) {
    await dialogError(
      "Could not open project",
      projectOpenErrorMessage(error),
    );
    return false;
  }
}
