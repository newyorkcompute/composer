import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  isProjectCommittedContentDirty,
  isPreviewActive,
  type ProjectStore,
  type StoreAction,
} from "@composer/song";
import { saveChatNow } from "@/lib/agent/chat-save";
import { errorMessage } from "@/lib/ipc-error-message";
import { discardActivePreview } from "@/lib/preview/preview-actions";

export const PROJECT_AUTOSAVE_DEBOUNCE_MS = 1500;

/** Changes that keep coming are saved this often, instead of only once they stop. */
export const PROJECT_AUTOSAVE_MAX_WAIT_MS = 10_000;

/** How the last autosave of a song went. */
interface AutosaveResult {
  projectGeneration: number;
  revision: number;
  isInProject: boolean;
  error: string | null;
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
  /** Whether the latest changes are on disk, in the project or in a recovery copy. */
  isStored: boolean;
  /** Whether the person has to save the song themselves, because it has no project yet. */
  needsSaving: boolean;
  /** Why the latest changes could not be saved into the project, or null if they were. */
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
  const [lastAutosave, setLastAutosave] = useState<AutosaveResult | null>(null);
  const waitingSinceRef = useRef<number | null>(null);
  const generationRef = useRef(projectGeneration);
  const dirtySequenceRef = useRef(0);
  useLayoutEffect(() => {
    generationRef.current = projectGeneration;
  }, [projectGeneration]);

  const dirtySnapshot = getProjectDirtySnapshot(store, savedRevision);

  /** The saved chat leaves out what the song on disk lacks, so it is saved again after the song. */
  const saveChat = useCallback(
    (storedRevision: number) => {
      const { contentRevision, preview } = storeRef.current;
      return saveChatNow(contentRevision === storedRevision && preview === null);
    },
    [storeRef],
  );

  const writeProject = useCallback(
    async (method: "save" | "saveAs"): Promise<boolean> => {
      // The song can change while it is being written. Only this version is saved.
      const { committed, contentRevision } = storeRef.current;
      try {
        const result = await window.composer.projects[method](committed);
        if (!result) return false;
        dispatch({ type: "RENAME_PROJECT", name: result.name });
        setSavedRevision(contentRevision);
        // The song has a project now, whatever the last autosave said.
        setLastAutosave(null);
        await saveChat(contentRevision);
        return true;
      } catch (error) {
        console.error("Could not save Composer project:", error);
        return false;
      }
    },
    [dispatch, saveChat, storeRef],
  );
  const saveProject = useCallback(() => writeProject("save"), [writeProject]);
  const saveProjectAs = useCallback(() => writeProject("saveAs"), [writeProject]);

  /** Resolves to whether the changes are in the project, and not only in a recovery copy. */
  const autosave = useCallback(async (): Promise<boolean> => {
    const { committed, contentRevision } = storeRef.current;
    const generation = generationRef.current;
    const finish = (isInProject: boolean, error: string | null) => {
      if (generation !== generationRef.current) return;
      setLastAutosave({ projectGeneration: generation, revision: contentRevision, isInProject, error });
      if (isInProject) setSavedRevision(contentRevision);
    };
    try {
      const { isInProject } = await window.composer.projects.autosave(committed, generation);
      finish(isInProject, null);
      if (generation === generationRef.current) await saveChat(contentRevision);
      return isInProject;
    } catch (error) {
      console.error("Could not autosave Composer project:", error);
      finish(false, errorMessage(error, "Something went wrong."));
      return false;
    }
  }, [saveChat, storeRef]);

  const confirmReplacement = useCallback(async (): Promise<boolean> => {
    const current = storeRef.current;
    const snapshot = getProjectDirtySnapshot(current, savedRevision);
    const hasUnsavedContent = snapshot.isContentDirty && !(await autosave());
    if (!snapshot.isContentDirty) await saveChat(current.contentRevision);
    if (!hasUnsavedContent && !snapshot.isPreviewActive) return true;

    const confirmed = await window.composer.projects.confirmDiscard({
      hasUnsavedContent,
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
  }, [autosave, dispatch, saveChat, savedRevision, storeRef]);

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
    if (!dirtySnapshot.isContentDirty) {
      waitingSinceRef.current = null;
      return;
    }
    waitingSinceRef.current ??= Date.now();
    const latest = waitingSinceRef.current + PROJECT_AUTOSAVE_MAX_WAIT_MS - Date.now();
    const timeout = setTimeout(() => {
      waitingSinceRef.current = null;
      void autosave();
    }, Math.max(0, Math.min(PROJECT_AUTOSAVE_DEBOUNCE_MS, latest)));
    return () => clearTimeout(timeout);
  }, [autosave, dirtySnapshot.isContentDirty, store.committed]);

  useEffect(
    () =>
      window.composer.app.onAutosaveRequested((requestId) => {
        void autosave().then((isInProject) =>
          window.composer.app.respondToAutosave(requestId, isInProject),
        );
      }),
    [autosave],
  );

  useEffect(
    () =>
      window.composer.app.onSaveBeforeClose(() => {
        void saveProject().then((saved) =>
          window.composer.app.respondToClose(saved),
        );
      }),
    [saveProject],
  );

  const autosaveOfChanges =
    dirtySnapshot.isContentDirty && lastAutosave?.projectGeneration === projectGeneration
      ? lastAutosave
      : null;

  return {
    isDirty: dirtySnapshot.isDirty,
    isContentDirty: dirtySnapshot.isContentDirty,
    isPreviewActive: dirtySnapshot.isPreviewActive,
    isStored:
      !dirtySnapshot.isContentDirty ||
      (autosaveOfChanges?.revision === store.contentRevision && autosaveOfChanges.error === null),
    needsSaving: autosaveOfChanges !== null && !autosaveOfChanges.isInProject,
    autosaveError: autosaveOfChanges?.error ?? null,
    savedRevision,
    setSavedRevision,
    saveProject,
    saveProjectAs,
    confirmReplacement,
  };
}
