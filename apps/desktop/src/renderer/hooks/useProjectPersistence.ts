import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  isProjectContentDirty,
  type Project,
  type ProjectStore,
} from "@/lib/project";

export const PROJECT_AUTOSAVE_DEBOUNCE_MS = 1500;

/** Schedules a debounced autosave; returns a cleanup that cancels the pending call. */
export function scheduleDebouncedProjectAutosave(
  committed: Project,
  onAutosave: (project: Project) => void | Promise<void>,
  delayMs = PROJECT_AUTOSAVE_DEBOUNCE_MS,
): () => void {
  const timeout = setTimeout(() => {
    void Promise.resolve(onAutosave(committed)).catch(console.error);
  }, delayMs);
  return () => clearTimeout(timeout);
}

interface UseProjectPersistenceOptions {
  store: ProjectStore;
  storeRef: RefObject<ProjectStore>;
  onRecoveryProject: (
    project: ProjectStore["committed"],
    projectGeneration: number,
  ) => void;
}

export interface UseProjectPersistenceResult {
  isDirty: boolean;
  savedRevision: number;
  setSavedRevision: (revision: number) => void;
  saveProject: () => Promise<boolean>;
  saveProjectAs: () => Promise<boolean>;
  confirmReplacement: () => Promise<boolean>;
}

export function useProjectPersistence({
  store,
  storeRef,
  onRecoveryProject,
}: UseProjectPersistenceOptions): UseProjectPersistenceResult {
  const [savedRevision, setSavedRevision] = useState(0);
  const recoveryChecked = useRef(false);

  const isDirty = isProjectContentDirty(store, savedRevision);

  const saveProject = useCallback(async (): Promise<boolean> => {
    try {
      const result = await window.composer.projects.save(
        storeRef.current.committed,
      );
      if (!result) return false;
      setSavedRevision(storeRef.current.contentRevision);
      return true;
    } catch (error) {
      console.error("Could not save Composer project:", error);
      return false;
    }
  }, [storeRef]);

  const saveProjectAs = useCallback(async (): Promise<boolean> => {
    try {
      const result = await window.composer.projects.saveAs(
        storeRef.current.committed,
      );
      if (!result) return false;
      setSavedRevision(storeRef.current.contentRevision);
      return true;
    } catch (error) {
      console.error("Could not save Composer project:", error);
      return false;
    }
  }, [storeRef]);

  const confirmReplacement = useCallback(async (): Promise<boolean> => {
    if (!isProjectContentDirty(storeRef.current, savedRevision)) {
      return true;
    }
    return window.composer.projects.confirmDiscard();
  }, [savedRevision, storeRef]);

  useEffect(() => {
    void window.composer.projects.setDirty(isDirty).catch(console.error);
  }, [isDirty]);

  useEffect(() => {
    if (!isDirty) return;
    return scheduleDebouncedProjectAutosave(
      store.committed,
      (project) => window.composer.projects.autosave(project),
    );
  }, [isDirty, store.committed]);

  useEffect(() => {
    if (recoveryChecked.current) return;
    recoveryChecked.current = true;
    void window.composer.projects
      .loadRecovery()
      .then((result) => {
        if (!result) return;
        onRecoveryProject(result.project, result.projectGeneration);
        setSavedRevision(-1);
      })
      .catch(console.error);
  }, [onRecoveryProject]);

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
    isDirty,
    savedRevision,
    setSavedRevision,
    saveProject,
    saveProjectAs,
    confirmReplacement,
  };
}
