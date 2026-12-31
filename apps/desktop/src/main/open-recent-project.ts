import { IPC_CHANNELS, type PreviewDiscardedByMainEvent } from "../shared/ipc";
import { projectOpenErrorMessage } from "./file-error-message";
import { markProjectOpened } from "./ipc/project-dirty-state";
import type { ProjectWindow, ProjectWindowState } from "./project-window";

export function markPreviewDiscardedOnMain(state: ProjectWindowState): void {
  state.previewActive = false;
  state.previewActiveSuppressed = true;
}

/** Opens it in place of the window's song, unless another window has it open already. */
export async function openRecentProject(window: ProjectWindow, filePath: string): Promise<boolean> {
  const { browserWindow, services, state, pendingChanges } = window;
  const { projectService } = services;
  if (await projectService.showElsewhere(filePath)) return false;

  const hadActivePreview = state.previewActive;
  const hadUnsavedContent = state.projectContentDirty && !(await pendingChanges.save());

  if (hadUnsavedContent || hadActivePreview) {
    const { projectGeneration } = projectService.getGeneration();
    const confirmed = await projectService.confirmDiscard(browserWindow, {
      hasUnsavedContent: hadUnsavedContent,
      hasActivePreview: hadActivePreview,
      projectGeneration,
    });
    if (!confirmed) return false;

    if (hadActivePreview) {
      const event: PreviewDiscardedByMainEvent = { projectGeneration };
      window.send(IPC_CHANNELS.previewDiscardedByMain, event);
      markPreviewDiscardedOnMain(state);
    }
  }

  try {
    const opened = await projectService.openPath(filePath);
    if (!opened) return false;
    markProjectOpened(state, opened.projectGeneration);
    window.send(IPC_CHANNELS.projectOpened, opened);
    return true;
  } catch (error) {
    await window.showError("Could not open project", projectOpenErrorMessage(error));
    return false;
  }
}
