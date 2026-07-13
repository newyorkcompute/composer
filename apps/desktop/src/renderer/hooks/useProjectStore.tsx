"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createInitialStore,
  DEMO_PROJECT,
  projectReducer,
  resolveProject,
  type ProjectStore,
  type StoreAction,
} from "@/lib/project";
import { resetWaveformCacheForSession } from "@/lib/audio/waveform-cache";

interface ProjectStoreContextValue {
  store: ProjectStore;
  project: ReturnType<typeof resolveProject>;
  dispatch: (action: StoreAction) => void;
  projectGeneration: number;
  canUndo: boolean;
  canRedo: boolean;
  isDirty: boolean;
  newProject: () => Promise<void>;
  openProject: () => Promise<void>;
  saveProject: () => Promise<boolean>;
  saveProjectAs: () => Promise<boolean>;
}

const ProjectStoreContext = createContext<ProjectStoreContextValue | null>(null);

function activateWaveformSession(projectId: string, generation: number): void {
  resetWaveformCacheForSession(`${generation}:${projectId}`);
}

export function ProjectStoreProvider({ children }: { children: ReactNode }) {
  const [store, dispatch] = useReducer(projectReducer, undefined, createInitialStore);
  const [projectGeneration, setProjectGeneration] = useState(1);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(DEMO_PROJECT),
  );
  const storeRef = useRef(store);
  const recoveryChecked = useRef(false);
  storeRef.current = store;

  const committedSnapshot = JSON.stringify(store.committed);
  const isDirty = committedSnapshot !== savedSnapshot || store.preview !== null;

  const saveProject = useCallback(async (): Promise<boolean> => {
    try {
      const result = await window.composer.projects.save(
        storeRef.current.committed,
      );
      if (!result) return false;
      setSavedSnapshot(JSON.stringify(storeRef.current.committed));
      return true;
    } catch (error) {
      console.error("Could not save Composer project:", error);
      return false;
    }
  }, []);

  const saveProjectAs = useCallback(async (): Promise<boolean> => {
    try {
      const result = await window.composer.projects.saveAs(
        storeRef.current.committed,
      );
      if (!result) return false;
      setSavedSnapshot(JSON.stringify(storeRef.current.committed));
      return true;
    } catch (error) {
      console.error("Could not save Composer project:", error);
      return false;
    }
  }, []);

  const openLoadedProject = useCallback(
    (project: ProjectStore["committed"], generation: number) => {
      activateWaveformSession(project.id, generation);
      dispatch({ type: "LOAD_PROJECT", project });
      setSavedSnapshot(JSON.stringify(project));
      setProjectGeneration(generation);
    },
    [],
  );

  const confirmReplacement = useCallback(async (): Promise<boolean> => {
    if (
      JSON.stringify(storeRef.current.committed) === savedSnapshot &&
      storeRef.current.preview === null
    ) {
      return true;
    }
    return window.composer.projects.confirmDiscard();
  }, [savedSnapshot]);

  const openProject = useCallback(async () => {
    if (!(await confirmReplacement())) return;
    try {
      const result = await window.composer.projects.open();
      if (result) openLoadedProject(result.project, result.projectGeneration);
    } catch (error) {
      console.error("Could not open Composer project:", error);
    }
  }, [confirmReplacement, openLoadedProject]);

  const newProject = useCallback(async () => {
    if (!(await confirmReplacement())) return;
    try {
      const result = await window.composer.projects.startNew();
      activateWaveformSession(DEMO_PROJECT.id, result.projectGeneration);
      dispatch({ type: "LOAD_PROJECT", project: DEMO_PROJECT });
      setSavedSnapshot(JSON.stringify(DEMO_PROJECT));
      setProjectGeneration(result.projectGeneration);
    } catch (error) {
      console.error("Could not create Composer project:", error);
    }
  }, [confirmReplacement]);

  useEffect(() => {
    void window.composer.projects.setDirty(isDirty).catch(console.error);
  }, [isDirty]);

  useEffect(() => {
    if (!isDirty) return;
    const timeout = window.setTimeout(() => {
      void window.composer.projects
        .autosave(store.committed)
        .catch(console.error);
    }, 1500);
    return () => window.clearTimeout(timeout);
  }, [isDirty, store.committed]);

  useEffect(() => {
    if (recoveryChecked.current) return;
    recoveryChecked.current = true;
    void window.composer.projects
      .loadRecovery()
      .then((result) => {
        if (!result) return;
        activateWaveformSession(result.project.id, result.projectGeneration);
        dispatch({ type: "LOAD_PROJECT", project: result.project });
        setSavedSnapshot("__recovered_project__");
        setProjectGeneration(result.projectGeneration);
      })
      .catch(console.error);
  }, []);

  useEffect(
    () =>
      window.composer.app.onMenuCommand((command) => {
        if (command === "new") void newProject();
        if (command === "open") void openProject();
        if (command === "save") void saveProject();
        if (command === "saveAs") void saveProjectAs();
      }),
    [newProject, openProject, saveProject, saveProjectAs],
  );

  useEffect(
    () =>
      window.composer.app.onProjectOpened((result) => {
        openLoadedProject(result.project, result.projectGeneration);
      }),
    [openLoadedProject],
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

  useEffect(() => {
    void window.composer.projects
      .getGeneration()
      .then((result) => {
        activateWaveformSession(
          storeRef.current.committed.id,
          result.projectGeneration,
        );
        setProjectGeneration(result.projectGeneration);
      })
      .catch(console.error);
  }, []);

  const value = useMemo<ProjectStoreContextValue>(
    () => ({
      store,
      project: resolveProject(store),
      dispatch,
      projectGeneration,
      canUndo: store.past.length > 0,
      canRedo: store.future.length > 0,
      isDirty,
      newProject,
      openProject,
      saveProject,
      saveProjectAs,
    }),
    [isDirty, newProject, openProject, projectGeneration, saveProject, saveProjectAs, store],
  );

  return (
    <ProjectStoreContext.Provider value={value}>{children}</ProjectStoreContext.Provider>
  );
}

export function useProjectStore(): ProjectStoreContextValue {
  const ctx = useContext(ProjectStoreContext);
  if (!ctx) throw new Error("useProjectStore must be used within ProjectStoreProvider");
  return ctx;
}

export function useProjectDispatch(): (action: StoreAction) => void {
  return useProjectStore().dispatch;
}

export function useSelectionActions() {
  const { project, dispatch } = useProjectStore();

  const setSelection = useCallback(
    (partial: Partial<typeof project.selection>) => {
      dispatch({
        type: "SET_SELECTION",
        selection: { ...project.selection, ...partial },
      });
    },
    [dispatch, project],
  );

  return { setSelection };
}
