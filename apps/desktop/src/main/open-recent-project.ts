import type { BrowserWindow } from "electron";

import type {
  OpenProjectResult,
  PreviewDiscardedByMainEvent,
} from "../shared/ipc";
import type { ProjectService } from "./project-service";
import type { MainAppState } from "./ipc/types";

export interface OpenRecentProjectDeps {
  mainWindow: BrowserWindow;
  projectService: ProjectService;
  appState: MainAppState;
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
    filePath,
    notifyPreviewDiscarded,
    notifyProjectOpened,
    dialogError,
  } = deps;

  const hadActivePreview = appState.previewActive;
  const hadUnsavedContent = appState.projectContentDirty;
  const contentDirtyBeforeOpen = appState.projectContentDirty;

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
    appState.projectContentDirty = contentDirtyBeforeOpen;
    await dialogError(
      "Could not open project",
      error instanceof Error ? error.message : "Unknown error",
    );
    return false;
  }
}
