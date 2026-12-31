import { IPC_CHANNELS, type RestoredVersion } from "../shared/ipc";
import type { ProjectWindow } from "./project-window";

/** Puts an older version of the open project in the window. The page makes it an edit, so Undo takes it back. */
export async function restoreVersion(window: ProjectWindow, fileName: string): Promise<void> {
  const { services, state, pendingChanges } = window;
  if (state.previewActive) {
    await window.showError(
      "Assistant still working",
      "Wait for the assistant to finish, or stop it in the chat, before going back to an older version.",
    );
    return;
  }
  const { projectGeneration } = services.projectService.getGeneration();
  // The version that is kept to return to should have the latest changes.
  if (state.projectContentDirty && !(await pendingChanges.save())) {
    await window.showError(
      "Could not go back to that version",
      "Your latest changes could not be saved first, and going back could lose them. Choose File > Save to see why, then try again.",
    );
    return;
  }
  try {
    const project = await services.projectService.readVersion(fileName);
    const version: RestoredVersion = { project, projectGeneration };
    window.send(IPC_CHANNELS.versionRestored, version);
  } catch (error) {
    console.error("Could not go back to an older version:", error);
    await window.showError(
      "Could not go back to that version",
      "Its file is missing or damaged. Your song is unchanged.",
    );
  }
}
