import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  isProjectCommittedContentDirty,
  isPreviewActive,
  type Project,
  type ProjectStore,
  type StoreAction,
} from "@composer/song";
import { errorMessage } from "@/lib/ipc-error-message";
import { discardActivePreview } from "@/lib/preview/preview-actions";

export const PROJECT_AUTOSAVE_DEBOUNCE_MS = 1500;

/** Schedules a debounced autosave; returns a cleanup that cancels the pending call. */
export function scheduleDebouncedProjectAutosave(
  committed: Project,
  onAutosave: (project: Project) => Promise<void>,
  delayMs = PROJECT_AUTOSAVE_DEBOUNCE_MS,
): () => void {
  const timeout = setTimeout(() => {
    void onAutosave(committed);
  }, delayMs);
  return () => clearTimeout(timeout);
}

export interface ProjectDirtySnapshot {
  isDirty: boolean;
  isContentDirty: boolean;
  isPreviewActive: boolean;
}

export function getProjectDirtySnapshot(
  store: ProjectStore,
  savedRevision: number,
): ProjectDirtySnapshot {
  const isContentDirty = isProjectCommittedContentDirty(store, savedRevision);
  const previewActive = isPreviewActive(store);
  return {
    isDirty: isContentDirty || previewActive,
    isContentDirty,
    isPreviewActive: previewActive,
  };
}

interface UseProjectPersistenceOptions {
  store: ProjectStore;
  storeRef: RefObject<ProjectStore>;
  projectGeneration: number;
  dispatch: (action: StoreAction) => void;
}

export interface UseProjectPersistenceResult {
  isDirty: boolean;
  isContentDirty: boolean;
  isPreviewActive: boolean;
  /** Why the latest changes have no recovery copy, or null if they do. */
  autosaveError: string | null;
  savedRevision: number;
  setSavedRevision: (revision: number) => void;
  saveProject: () => Promise<boolean>;
  saveProjectAs: () => Promise<boolean>;
  confirmReplacement: () => Promise<boolean>;
}

export function useProjectPersistence({
  store,
  storeRef,
  projectGeneration,
  dispatch,
}: UseProjectPersistenceOptions): UseProjectPersistenceResult {
  const [savedRevision, setSavedRevision] = useState(0);
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const generationRef = useRef(projectGeneration);
  const dirtySequenceRef = useRef(0);
  useLayoutEffect(() => {
    generationRef.current = projectGeneration;
  }, [projectGeneration]);

  const dirtySnapshot = getProjectDirtySnapshot(store, savedRevision);

  const writeProject = useCallback(
    async (method: "save" | "saveAs"): Promise<boolean> => {
      // The song can change while it is being written. Only this version is saved.
      const { committed, contentRevision } = storeRef.current;
      try {
        const result = await window.composer.projects[method](committed);
        if (!result) return false;
        dispatch({ type: "RENAME_PROJECT", name: result.name });
        setSavedRevision(contentRevision);
        return true;
      } catch (error) {
        console.error("Could not save Composer project:", error);
        return false;
      }
    },
    [dispatch, storeRef],
  );
  const saveProject = useCallback(() => writeProject("save"), [writeProject]);
  const saveProjectAs = useCallback(() => writeProject("saveAs"), [writeProject]);

  const confirmReplacement = useCallback(async (): Promise<boolean> => {
    const current = storeRef.current;
    const snapshot = getProjectDirtySnapshot(current, savedRevision);
    if (!snapshot.isDirty) return true;

    const confirmed = await window.composer.projects.confirmDiscard({
      hasUnsavedContent: snapshot.isContentDirty,
      hasActivePreview: snapshot.isPreviewActive,
      projectGeneration: generationRef.current,
    });
    if (!confirmed) return false;

    if (snapshot.isPreviewActive) {
      await discardActivePreview(dispatch, generationRef.current, {
        manifestAlreadyRejected: true,
      });
    }
    return true;
  }, [dispatch, savedRevision, storeRef]);

  useEffect(() => {
    dirtySequenceRef.current += 1;
    void window.composer.projects
      .setDirty({
        contentDirty: dirtySnapshot.isContentDirty,
        previewActive: dirtySnapshot.isPreviewActive,
        projectGeneration,
        sequence: dirtySequenceRef.current,
      })
      .catch(console.error);
  }, [
    dirtySnapshot.isContentDirty,
    dirtySnapshot.isPreviewActive,
    projectGeneration,
  ]);

  useEffect(() => {
    if (!dirtySnapshot.isContentDirty) return;
    return scheduleDebouncedProjectAutosave(
      store.committed,
      async (project) => {
        try {
          await window.composer.projects.autosave(project);
          setAutosaveError(null);
        } catch (error) {
          console.error("Could not autosave Composer project:", error);
          setAutosaveError(errorMessage(error, "Something went wrong."));
        }
      },
    );
  }, [dirtySnapshot.isContentDirty, store.committed]);

  useEffect(
    () =>
      window.composer.app.onSaveBeforeClose(() => {
        void saveProject().then((saved) =>
          window.composer.app.respondToClose(saved),
        );
      }),
    [saveProject],
  );

  return {
    isDirty: dirtySnapshot.isDirty,
    isContentDirty: dirtySnapshot.isContentDirty,
    isPreviewActive: dirtySnapshot.isPreviewActive,
    // Saved changes need no recovery copy.
    autosaveError: dirtySnapshot.isContentDirty ? autosaveError : null,
    savedRevision,
    setSavedRevision,
    saveProject,
    saveProjectAs,
    confirmReplacement,
  };
}
