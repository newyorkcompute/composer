import type { RestoredVersion } from "../shared/ipc";
import type { MainAppState } from "./ipc/types";
import type { PendingChanges } from "./pending-changes";
import type { ProjectService } from "./project-service";

/** Puts an older version of the open project in the window. The page makes it an edit, so Undo takes it back. */
export async function restoreVersion({
  projectService,
  appState,
  pendingChanges,
  fileName,
  notifyVersionRestored,
  dialogError,
}: {
  projectService: ProjectService;
  appState: MainAppState;
  pendingChanges: PendingChanges;
  fileName: string;
  notifyVersionRestored: (version: RestoredVersion) => void;
  dialogError: (title: string, detail: string) => Promise<void>;
}): Promise<void> {
  if (appState.previewActive) {
    await dialogError(
      "Assistant still working",
      "Wait for the assistant to finish, or stop it in the chat, before going back to an older version.",
    );
    return;
  }
  const { projectGeneration } = projectService.getGeneration();
  // The version that is kept to return to should have the latest changes.
  if (appState.projectContentDirty && !(await pendingChanges.save())) {
    await dialogError(
      "Could not go back to that version",
      "Your latest changes could not be saved first, and going back could lose them. Choose File > Save to see why, then try again.",
    );
    return;
  }
  try {
    const project = await projectService.readVersion(fileName);
    notifyVersionRestored({ project, projectGeneration });
  } catch (error) {
    console.error("Could not go back to an older version:", error);
    await dialogError(
      "Could not go back to that version",
      "Its file is missing or damaged. Your song is unchanged.",
    );
  }
}
