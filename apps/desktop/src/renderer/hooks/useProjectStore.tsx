"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  bootstrapProjectSession,
  createInitialStore,
  EMPTY_PROJECT,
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
import { resetAudioAnalysisCacheForSession } from "@/lib/audio/audio-analysis-cache";
import {
  overlayStoreSelection,
  ProjectStoreSubscriptions,
  type ProjectContentSnapshot,
  type ProjectSelectionSnapshot,
} from "./project-store-subscription";
import { useProjectPersistence } from "./useProjectPersistence";
import {
  clearPreviewRegistryOnProjectLoad,
} from "@/lib/preview/preview-actions";
import { handlePreviewDiscardedByMain } from "@/lib/preview/preview-lifecycle";

interface ProjectStoreContextValue {
  store: ProjectStore;
  project: ReturnType<typeof resolveProject>;
  dispatch: (action: StoreAction) => void;
  projectGeneration: number;
  canUndo: boolean;
  canRedo: boolean;
  isDirty: boolean;
  isContentDirty: boolean;
  isPreviewActive: boolean;
  newProject: () => Promise<void>;
  openProject: () => Promise<void>;
  saveProject: () => Promise<boolean>;
  saveProjectAs: () => Promise<boolean>;
}

interface ProjectStoreRuntimeContextValue {
  dispatch: (action: StoreAction) => void;
  subscribeContent: (listener: () => void) => () => void;
  getContentSnapshot: () => ProjectContentSnapshot;
  subscribeSelection: (listener: () => void) => () => void;
  getSelectionSnapshot: () => ProjectSelectionSnapshot;
}

interface ProjectStoreMetaContextValue {
  projectGeneration: number;
  projectSessionReady: boolean;
  isDirty: boolean;
  isContentDirty: boolean;
  isPreviewActive: boolean;
  newProject: () => Promise<void>;
  openProject: () => Promise<void>;
  saveProject: () => Promise<boolean>;
  saveProjectAs: () => Promise<boolean>;
}

const ProjectStoreRuntimeContext = createContext<ProjectStoreRuntimeContextValue | null>(null);
const ProjectStoreMetaContext = createContext<ProjectStoreMetaContextValue | null>(null);

const SERVER_CONTENT_SNAPSHOT: ProjectContentSnapshot = {
  version: 0,
  store: createInitialStore(EMPTY_PROJECT),
  project: EMPTY_PROJECT,
  canUndo: false,
  canRedo: false,
};

const SERVER_SELECTION_SNAPSHOT: ProjectSelectionSnapshot = {
  version: 0,
  selection: EMPTY_PROJECT.selection,
};

/** Process-wide: Strict Mode remount must not apply bootstrap twice. */
let startupBootstrapApplied = false;

function stalePreviewNoticeMessage(removedCount?: number): string {
  if (removedCount != null && removedCount > 0) {
    return removedCount === 1
      ? "Discarded 1 unfinished preview file from the previous session."
      : `Discarded ${removedCount} unfinished preview files from the previous session.`;
  }
  return "Discarded an unfinished preview from the previous session.";
}

function activateWaveformSession(projectId: string, generation: number): void {
  const namespace = `${generation}:${projectId}`;
  resetWaveformCacheForSession(namespace);
  resetAudioAnalysisCacheForSession(namespace);
}

function useProjectStoreRuntime(): ProjectStoreRuntimeContextValue {
  const ctx = useContext(ProjectStoreRuntimeContext);
  if (!ctx) throw new Error("useProjectStore must be used within ProjectStoreProvider");
  return ctx;
}

export function useProjectStoreMeta(): ProjectStoreMetaContextValue {
  const ctx = useContext(ProjectStoreMetaContext);
  if (!ctx) throw new Error("useProjectStore must be used within ProjectStoreProvider");
  return ctx;
}

function useProjectContentSnapshot(): ProjectContentSnapshot {
  const runtime = useProjectStoreRuntime();
  return useSyncExternalStore(
    runtime.subscribeContent,
    runtime.getContentSnapshot,
    () => SERVER_CONTENT_SNAPSHOT,
  );
}

function useProjectSelectionSnapshot(): ProjectSelectionSnapshot {
  const runtime = useProjectStoreRuntime();
  return useSyncExternalStore(
    runtime.subscribeSelection,
    runtime.getSelectionSnapshot,
    () => SERVER_SELECTION_SNAPSHOT,
  );
}

function createEmptyProjectStore(): ProjectStore {
  return createInitialStore(EMPTY_PROJECT);
}

export function ProjectStoreProvider({ children }: { children: ReactNode }) {
  const [store, dispatch] = useReducer(projectReducer, undefined, createEmptyProjectStore);
  const [projectGeneration, setProjectGeneration] = useState(1);
  const [projectSessionReady, setProjectSessionReady] = useState(false);
  const projectGenerationRef = useRef(projectGeneration);
  const storeRef = useRef(store);
  useLayoutEffect(() => {
    storeRef.current = store;
  });
  useLayoutEffect(() => {
    projectGenerationRef.current = projectGeneration;
  }, [projectGeneration]);

  const canUndo = store.past.length > 0;
  const canRedo = store.future.length > 0;
  const [textEntryFocused, setTextEntryFocused] = useState(false);
  const textEntryFocusedRef = useRef(false);

  const subscriptionsRef = useRef<ProjectStoreSubscriptions | null>(null);
  if (subscriptionsRef.current === null) {
    subscriptionsRef.current = new ProjectStoreSubscriptions(store, canUndo, canRedo);
  }
  // Sync snapshots during render so getSnapshot matches this commit.
  // Notify subscribers after commit; notifying during render updates
  // descendants while this provider is still rendering.
  subscriptionsRef.current.syncFromReact(store, canUndo, canRedo);
  useLayoutEffect(() => {
    subscriptionsRef.current?.flushNotifications();
  }, [store, canUndo, canRedo]);

  const onRecoveryProject = useCallback(
    (
      project: ProjectStore["committed"],
      generation: number,
      discardedStalePreview?: boolean,
      stalePreviewAssetsRemoved?: number,
    ) => {
      clearPreviewRegistryOnProjectLoad();
      activateWaveformSession(project.id, generation);
      dispatch({ type: "LOAD_PROJECT", project });
      setProjectGeneration(generation);
      if (discardedStalePreview) {
        setStalePreviewNotice(stalePreviewNoticeMessage(stalePreviewAssetsRemoved));
      }
    },
    [],
  );

  const [stalePreviewNotice, setStalePreviewNotice] = useState<string | null>(
    null,
  );

  const {
    isDirty,
    isContentDirty,
    isPreviewActive,
    setSavedRevision,
    saveProject,
    saveProjectAs,
    confirmReplacement,
  } = useProjectPersistence({
    store,
    storeRef,
    projectGeneration,
    dispatch,
  });

  const openLoadedProject = useCallback(
    (
      project: ProjectStore["committed"],
      generation: number,
      discardedStalePreview?: boolean,
      stalePreviewAssetsRemoved?: number,
    ) => {
      clearPreviewRegistryOnProjectLoad();
      activateWaveformSession(project.id, generation);
      dispatch({ type: "LOAD_PROJECT", project });
      setSavedRevision(0);
      setProjectGeneration(generation);
      if (discardedStalePreview) {
        setStalePreviewNotice(stalePreviewNoticeMessage(stalePreviewAssetsRemoved));
      }
    },
    [setSavedRevision],
  );

  const openProject = useCallback(async () => {
    if (!(await confirmReplacement())) return;
    try {
      const result = await window.composer.projects.open();
      if (result) {
        openLoadedProject(
          result.project,
          result.projectGeneration,
          result.discardedStalePreview,
          result.stalePreviewAssetsRemoved,
        );
      }
    } catch (error) {
      console.error("Could not open Composer project:", error);
    }
  }, [confirmReplacement, openLoadedProject]);

  const newProject = useCallback(async () => {
    if (!(await confirmReplacement())) return;
    try {
      const result = await window.composer.projects.startNew();
      activateWaveformSession(EMPTY_PROJECT.id, result.projectGeneration);
      dispatch({ type: "LOAD_PROJECT", project: EMPTY_PROJECT });
      setSavedRevision(0);
      setProjectGeneration(result.projectGeneration);
      if (result.discardedStalePreview) {
        setStalePreviewNotice(
          stalePreviewNoticeMessage(result.stalePreviewAssetsRemoved),
        );
      }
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

    let focusOutTimeoutId: number | null = null;
    const clearFocusOutTimeout = () => {
      if (focusOutTimeoutId !== null) {
        window.clearTimeout(focusOutTimeoutId);
        focusOutTimeoutId = null;
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      clearFocusOutTimeout();
      const newValue = readTextEntryFocus(event.target);
      textEntryFocusedRef.current = newValue;
      setTextEntryFocused(newValue);
    };
    const onFocusOut = (event: FocusEvent) => {
      clearFocusOutTimeout();
      if (event.relatedTarget) {
        const newValue = readTextEntryFocus(event.relatedTarget);
        textEntryFocusedRef.current = newValue;
        setTextEntryFocused(newValue);
        return;
      }

      focusOutTimeoutId = window.setTimeout(() => {
        focusOutTimeoutId = null;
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
      clearFocusOutTimeout();
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  useEffect(() => {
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
        openLoadedProject(
          result.project,
          result.projectGeneration,
          result.discardedStalePreview,
          result.stalePreviewAssetsRemoved,
        );
      }),
    [openLoadedProject],
  );

  useEffect(
    () =>
      window.composer.app.onPreviewDiscardedByMain((event) => {
        handlePreviewDiscardedByMain(
          event,
          projectGenerationRef.current,
          dispatch,
        );
      }),
    [dispatch],
  );

  useEffect(() => {
    let cancelled = false;
    // Shared module promise: Strict Mode remounts must not call recovery twice.
    void bootstrapProjectSession(window.composer.projects)
      .then((bootstrap) => {
        if (cancelled || startupBootstrapApplied) return;
        startupBootstrapApplied = true;
        if (bootstrap.kind === "recovered") {
          onRecoveryProject(
            bootstrap.opened.project,
            bootstrap.opened.projectGeneration,
            bootstrap.opened.discardedStalePreview,
            bootstrap.opened.stalePreviewAssetsRemoved,
          );
          setSavedRevision(-1);
        } else {
          activateWaveformSession(EMPTY_PROJECT.id, bootstrap.session.projectGeneration);
          setProjectGeneration(bootstrap.session.projectGeneration);
          if (bootstrap.session.discardedStalePreview) {
            setStalePreviewNotice(
              stalePreviewNoticeMessage(bootstrap.session.stalePreviewAssetsRemoved),
            );
          }
        }
        setProjectSessionReady(true);
      })
      .catch((error) => {
        if (cancelled || startupBootstrapApplied) return;
        startupBootstrapApplied = true;
        console.error("Could not bootstrap Composer project session:", error);
        setProjectSessionReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [onRecoveryProject, setSavedRevision]);

  useEffect(() => {
    if (!stalePreviewNotice) return;
    const timeout = window.setTimeout(() => setStalePreviewNotice(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [stalePreviewNotice]);

  const subscriptions = subscriptionsRef.current;
  const runtimeValue = useMemo<ProjectStoreRuntimeContextValue>(
    () => ({
      dispatch,
      subscribeContent: subscriptions.subscribeContent,
      getContentSnapshot: subscriptions.getContentSnapshot,
      subscribeSelection: subscriptions.subscribeSelection,
      getSelectionSnapshot: subscriptions.getSelectionSnapshot,
    }),
    [dispatch, subscriptions],
  );

  const metaValue = useMemo<ProjectStoreMetaContextValue>(
    () => ({
      projectGeneration,
      projectSessionReady,
      isDirty,
      isContentDirty,
      isPreviewActive,
      newProject,
      openProject,
      saveProject,
      saveProjectAs,
    }),
    [
      isContentDirty,
      isDirty,
      isPreviewActive,
      newProject,
      openProject,
      projectGeneration,
      projectSessionReady,
      saveProject,
      saveProjectAs,
    ],
  );

  return (
    <ProjectStoreRuntimeContext.Provider value={runtimeValue}>
      <ProjectStoreMetaContext.Provider value={metaValue}>
        {stalePreviewNotice ? (
          <div className="editor-stale-preview-notice" role="status" aria-live="polite">
            {stalePreviewNotice}
          </div>
        ) : null}
        {children}
      </ProjectStoreMetaContext.Provider>
    </ProjectStoreRuntimeContext.Provider>
  );
}

export function useProjectContent(): Pick<
  ProjectStoreContextValue,
  "store" | "project" | "canUndo" | "canRedo" | "dispatch"
> {
  const runtime = useProjectStoreRuntime();
  const content = useProjectContentSnapshot();
  return useMemo(
    () => ({
      store: content.store,
      project: content.project,
      canUndo: content.canUndo,
      canRedo: content.canRedo,
      dispatch: runtime.dispatch,
    }),
    [runtime.dispatch, content],
  );
}

export function useProjectSelection(): {
  selection: ProjectStoreContextValue["project"]["selection"];
  dispatch: ProjectStoreContextValue["dispatch"];
} {
  const runtime = useProjectStoreRuntime();
  const selection = useProjectSelectionSnapshot();
  return useMemo(
    () => ({
      selection: selection.selection,
      dispatch: runtime.dispatch,
    }),
    [runtime.dispatch, selection],
  );
}

/** Content + selection without persistence/generation subscriptions. */
export function useProjectStoreWithSelection(): Pick<
  ProjectStoreContextValue,
  "store" | "project" | "dispatch" | "canUndo" | "canRedo"
> {
  const content = useProjectContent();
  const { selection } = useProjectSelection();
  return useMemo(
    () => ({
      store: overlayStoreSelection(content.store, selection),
      project: { ...content.project, selection },
      dispatch: content.dispatch,
      canUndo: content.canUndo,
      canRedo: content.canRedo,
    }),
    [content, selection],
  );
}

export function useProjectStore(): ProjectStoreContextValue {
  const runtime = useProjectStoreRuntime();
  const meta = useProjectStoreMeta();
  const content = useProjectContentSnapshot();
  const selection = useProjectSelectionSnapshot();

  return useMemo(
    () => ({
      store: overlayStoreSelection(content.store, selection.selection),
      project: { ...content.project, selection: selection.selection },
      dispatch: runtime.dispatch,
      projectGeneration: meta.projectGeneration,
      canUndo: content.canUndo,
      canRedo: content.canRedo,
      isDirty: meta.isDirty,
      isContentDirty: meta.isContentDirty,
      isPreviewActive: meta.isPreviewActive,
      newProject: meta.newProject,
      openProject: meta.openProject,
      saveProject: meta.saveProject,
      saveProjectAs: meta.saveProjectAs,
    }),
    [runtime.dispatch, meta, content, selection],
  );
}

export function useProjectDispatch(): (action: StoreAction) => void {
  return useProjectStoreRuntime().dispatch;
}

export function useSelectionActions() {
  const { selection } = useProjectSelection();
  const dispatch = useProjectDispatch();

  const setSelection = useCallback(
    (partial: Partial<typeof selection>) => {
      dispatch({
        type: "SET_SELECTION",
        selection: { ...selection, ...partial },
      });
    },
    [dispatch, selection],
  );

  return { setSelection };
}
