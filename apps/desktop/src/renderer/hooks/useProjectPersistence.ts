import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  isProjectCommittedContentDirty,
  isPreviewActive,
  type Project,
  type ProjectStore,
  type StoreAction,
} from "@/lib/project";
import { discardActivePreview } from "@/lib/preview/preview-actions";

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
  onRecoveryProject: (
    project: ProjectStore["committed"],
    projectGeneration: number,
    discardedStalePreview?: boolean,
    stalePreviewAssetsRemoved?: number,
  ) => void;
}

export interface UseProjectPersistenceResult {
  isDirty: boolean;
  isContentDirty: boolean;
  isPreviewActive: boolean;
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
  onRecoveryProject,
}: UseProjectPersistenceOptions): UseProjectPersistenceResult {
  const [savedRevision, setSavedRevision] = useState(0);
  const recoveryChecked = useRef(false);
  const generationRef = useRef(projectGeneration);
  const dirtySequenceRef = useRef(0);
  useLayoutEffect(() => {
    generationRef.current = projectGeneration;
  }, [projectGeneration]);

  const dirtySnapshot = getProjectDirtySnapshot(store, savedRevision);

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
      (project) => window.composer.projects.autosave(project),
    );
  }, [dirtySnapshot.isContentDirty, store.committed]);

  useEffect(() => {
    if (recoveryChecked.current) return;
    recoveryChecked.current = true;
    void window.composer.projects
      .loadRecovery()
      .then((result) => {
        if (!result) return;
        onRecoveryProject(
          result.project,
          result.projectGeneration,
          result.discardedStalePreview,
          result.stalePreviewAssetsRemoved,
        );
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
    isDirty: dirtySnapshot.isDirty,
    isContentDirty: dirtySnapshot.isContentDirty,
    isPreviewActive: dirtySnapshot.isPreviewActive,
    savedRevision,
    setSavedRevision,
    saveProject,
    saveProjectAs,
    confirmReplacement,
  };
}
