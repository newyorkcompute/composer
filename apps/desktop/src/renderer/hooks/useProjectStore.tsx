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
import {
  domElementToEditorKeyboardNode,
  isEditorTextEntryTarget,
  resolveEditorMenuHistoryTarget,
} from "@/lib/editor/editor-history-shortcut";
import "@/lib/audio/asset-byte-cache";
import { resetWaveformCacheForSession } from "@/lib/audio/waveform-cache";
import { useProjectPersistence } from "./useProjectPersistence";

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
  const storeRef = useRef(store);
  storeRef.current = store;

  const canUndo = store.past.length > 0;
  const canRedo = store.future.length > 0;
  const [textEntryFocused, setTextEntryFocused] = useState(false);
  const textEntryFocusedRef = useRef(false);

  const onRecoveryProject = useCallback(
    (project: ProjectStore["committed"], generation: number) => {
      activateWaveformSession(project.id, generation);
      dispatch({ type: "LOAD_PROJECT", project });
      setProjectGeneration(generation);
    },
    [],
  );

  const {
    isDirty,
    setSavedRevision,
    saveProject,
    saveProjectAs,
    confirmReplacement,
  } = useProjectPersistence({
    store,
    storeRef,
    onRecoveryProject,
  });

  const openLoadedProject = useCallback(
    (project: ProjectStore["committed"], generation: number) => {
      activateWaveformSession(project.id, generation);
      dispatch({ type: "LOAD_PROJECT", project });
      setSavedRevision(0);
      setProjectGeneration(generation);
    },
    [setSavedRevision],
  );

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
      setSavedRevision(0);
      setProjectGeneration(result.projectGeneration);
    } catch (error) {
      console.error("Could not create Composer project:", error);
    }
  }, [confirmReplacement, setSavedRevision]);

  useEffect(() => {
    const readTextEntryFocus = (target: EventTarget | null): boolean =>
      isEditorTextEntryTarget(
        domElementToEditorKeyboardNode(
          target instanceof Element ? target : null,
        ),
      );

    const onFocusIn = (event: FocusEvent) => {
      const newValue = readTextEntryFocus(event.target);
      textEntryFocusedRef.current = newValue;
      setTextEntryFocused(newValue);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget) {
        const newValue = readTextEntryFocus(event.relatedTarget);
        textEntryFocusedRef.current = newValue;
        setTextEntryFocused(newValue);
        return;
      }

      // relatedTarget is null for both native menu-bar blur and in-window
      // clicks on non-focusable UI. Defer so document.hasFocus() reflects
      // menu-bar focus steal; keep the flag for menu, otherwise re-read.
      window.setTimeout(() => {
        if (!document.hasFocus()) return;
        const newValue = readTextEntryFocus(document.activeElement);
        textEntryFocusedRef.current = newValue;
        setTextEntryFocused(newValue);
      }, 0);
    };

    const initialValue = readTextEntryFocus(document.activeElement);
    textEntryFocusedRef.current = initialValue;
    setTextEntryFocused(initialValue);
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("focusout", onFocusOut);
    return () => {
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  useEffect(() => {
    // Keep Undo/Redo enabled while typing so menu accelerators still reach
    // text fields even when project history is empty.
    void window.composer.app
      .setHistoryState({
        canUndo: canUndo || textEntryFocused,
        canRedo: canRedo || textEntryFocused,
      })
      .catch(console.error);
  }, [canRedo, canUndo, textEntryFocused]);

  useEffect(
    () =>
      window.composer.app.onMenuCommand((command) => {
        if (command === "new") void newProject();
        if (command === "open") void openProject();
        if (command === "save") void saveProject();
        if (command === "saveAs") void saveProjectAs();
        if (command === "undo" || command === "redo") {
          const target = resolveEditorMenuHistoryTarget({
            action: command,
            textEntryFocused: textEntryFocusedRef.current,
            canUndo: storeRef.current.past.length > 0,
            canRedo: storeRef.current.future.length > 0,
          });
          if (target === "text") {
            document.execCommand(command);
            return;
          }
          if (target === "app") {
            dispatch({ type: command === "undo" ? "UNDO" : "REDO" });
          }
        }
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
      canUndo,
      canRedo,
      isDirty,
      newProject,
      openProject,
      saveProject,
      saveProjectAs,
    }),
    [
      canRedo,
      canUndo,
      isDirty,
      newProject,
      openProject,
      projectGeneration,
      saveProject,
      saveProjectAs,
      store,
    ],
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
