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
import { useNoticeToast, type Notice } from "@/hooks/useNoticeToast";
import {
  bootstrapProjectSession,
  type ProjectSessionBootstrap,
} from "@/lib/project/bootstrap-project-session";
import {
  createInitialStore,
  EMPTY_PROJECT,
  projectReducer,
  resolveProject,
  type ProjectStore,
  type StoreAction,
} from "@composer/song";
import {
  domElementToEditorKeyboardNode,
  hasOwnTextUndo,
  resolveEditorMenuHistoryTarget,
} from "@/lib/editor/editor-history-shortcut";
import "@/lib/audio/asset-byte-cache";
import { audioEngine } from "@/lib/audio/audio-engine";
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
import {
  DEFAULT_PROJECT_VIEW_STATE,
  type ProjectViewState,
} from "@composer/desktop/shared/project-view-state";
import type {
  OpenProjectResult,
  ProjectSessionResult,
} from "@composer/desktop/shared/ipc";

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
  viewState: ProjectViewState;
  updateViewState: (change: Partial<ProjectViewState>) => void;
  isDirty: boolean;
  isContentDirty: boolean;
  isPreviewActive: boolean;
  isStored: boolean;
  needsSaving: boolean;
  autosaveError: string | null;
  newProject: () => Promise<void>;
  openProject: () => Promise<void>;
  openLastProject: () => Promise<void>;
  saveProject: () => Promise<boolean>;
  saveProjectAs: () => Promise<boolean>;
}

const ProjectStoreRuntimeContext = createContext<ProjectStoreRuntimeContextValue | null>(null);
const ProjectStoreMetaContext = createContext<ProjectStoreMetaContextValue | null>(null);

/** Process-wide: a Strict Mode remount gets the same bootstrap, and must not apply it twice. */
let appliedBootstrap: ProjectSessionBootstrap | null = null;

function stalePreviewNoticeMessage(removedCount?: number): string {
  if (removedCount != null && removedCount > 0) {
    return removedCount === 1
      ? "Deleted 1 unfinished AI file from the previous session."
      : `Deleted ${removedCount} unfinished AI files from the previous session.`;
  }
  return "Deleted unfinished AI files from the previous session.";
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
  return useSyncExternalStore(runtime.subscribeContent, runtime.getContentSnapshot);
}

function useProjectSelectionSnapshot(): ProjectSelectionSnapshot {
  const runtime = useProjectStoreRuntime();
  return useSyncExternalStore(runtime.subscribeSelection, runtime.getSelectionSnapshot);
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

  const [stalePreviewNotice, setStalePreviewNotice] = useState<Notice | null>(null);
  useNoticeToast("unfinished-files", stalePreviewNotice, setStalePreviewNotice);
  const [viewState, setViewState] = useState(DEFAULT_PROJECT_VIEW_STATE);
  const viewStateRef = useRef(viewState);
  const applyViewState = useCallback((next: ProjectViewState) => {
    viewStateRef.current = next;
    setViewState(next);
  }, []);
  const updateViewState = useCallback((change: Partial<ProjectViewState>) => {
    const next = { ...viewStateRef.current, ...change };
    applyViewState(next);
    void window.composer.projects
      .setViewState(next, projectGenerationRef.current)
      .catch(console.error);
  }, [applyViewState]);

  const startSession = useCallback(
    (projectId: string, session: ProjectSessionResult) => {
      activateWaveformSession(projectId, session.projectGeneration);
      setProjectGeneration(session.projectGeneration);
      applyViewState(session.viewState);
      if (session.discardedStalePreview) {
        setStalePreviewNotice({
          kind: "info",
          message: stalePreviewNoticeMessage(session.stalePreviewAssetsRemoved),
        });
      }
    },
    [applyViewState],
  );

  const loadProject = useCallback(
    (opened: OpenProjectResult) => {
      clearPreviewRegistryOnProjectLoad();
      dispatch({ type: "LOAD_PROJECT", project: opened.project });
      startSession(opened.project.id, opened);
    },
    [startSession],
  );

  const {
    isDirty,
    isContentDirty,
    isPreviewActive,
    isStored,
    needsSaving,
    autosaveError,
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
    (opened: OpenProjectResult) => {
      // Songs can share an id, so the engine can't tell this from an edit to the one that plays.
      audioEngine.stop();
      loadProject(opened);
      setSavedRevision(0);
    },
    [loadProject, setSavedRevision],
  );

  const openWith = useCallback(async (open: () => Promise<OpenProjectResult | null>) => {
    if (!(await confirmReplacement())) return;
    try {
      const result = await open();
      if (result) openLoadedProject(result);
    } catch (error) {
      console.error("Could not open Composer project:", error);
    }
  }, [confirmReplacement, openLoadedProject]);
  const openProject = useCallback(() => openWith(window.composer.projects.open), [openWith]);
  const openLastProject = useCallback(() => openWith(window.composer.projects.openLast), [openWith]);

  const newProject = useCallback(async () => {
    if (!(await confirmReplacement())) return;
    try {
      const result = await window.composer.projects.startNew();
      audioEngine.stop();
      dispatch({ type: "LOAD_PROJECT", project: EMPTY_PROJECT });
      startSession(EMPTY_PROJECT.id, result);
      setSavedRevision(0);
    } catch (error) {
      console.error("Could not create Composer project:", error);
    }
  }, [confirmReplacement, setSavedRevision, startSession]);

  useEffect(() => {
    const readTextEntryFocus = (target: EventTarget | null): boolean =>
      hasOwnTextUndo(
        domElementToEditorKeyboardNode(
          target instanceof Element ? target : null,
        ),
      );

    const followFocus = (target: EventTarget | null) => {
      const focused = readTextEntryFocus(target);
      textEntryFocusedRef.current = focused;
      setTextEntryFocused(focused);
    };

    let focusOutTimeoutId: number | null = null;
    const clearFocusOutTimeout = () => {
      if (focusOutTimeoutId !== null) {
        window.clearTimeout(focusOutTimeoutId);
        focusOutTimeoutId = null;
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      clearFocusOutTimeout();
      followFocus(event.target);
    };
    const onFocusOut = (event: FocusEvent) => {
      clearFocusOutTimeout();
      if (event.relatedTarget) {
        followFocus(event.relatedTarget);
        return;
      }

      focusOutTimeoutId = window.setTimeout(() => {
        focusOutTimeoutId = null;
        if (!document.hasFocus()) return;
        followFocus(document.activeElement);
      }, 0);
    };

    followFocus(document.activeElement);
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
    () => window.composer.app.onProjectOpened(openLoadedProject),
    [openLoadedProject],
  );

  useEffect(
    () =>
      window.composer.app.onVersionRestored(({ project, projectGeneration: generation }) => {
        if (generation !== projectGenerationRef.current) return;
        dispatch({ type: "RESTORE_PROJECT", project });
      }),
    [dispatch],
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
        if (cancelled || appliedBootstrap === bootstrap) return;
        appliedBootstrap = bootstrap;
        if (bootstrap.kind === "opened") {
          loadProject(bootstrap.opened);
          setSavedRevision(bootstrap.opened.isUnsaved ? -1 : 0);
        } else {
          startSession(EMPTY_PROJECT.id, bootstrap.session);
        }
        setProjectSessionReady(true);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Could not bootstrap Composer project session:", error);
        setProjectSessionReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loadProject, setSavedRevision, startSession]);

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
      viewState,
      updateViewState,
      isDirty,
      isContentDirty,
      isPreviewActive,
      isStored,
      needsSaving,
      autosaveError,
      newProject,
      openProject,
      openLastProject,
      saveProject,
      saveProjectAs,
    }),
    [
      autosaveError,
      isStored,
      needsSaving,
      viewState,
      isContentDirty,
      isDirty,
      isPreviewActive,
      newProject,
      openProject,
      openLastProject,
      projectGeneration,
      projectSessionReady,
      saveProject,
      saveProjectAs,
      updateViewState,
    ],
  );

  return (
    <ProjectStoreRuntimeContext.Provider value={runtimeValue}>
      <ProjectStoreMetaContext.Provider value={metaValue}>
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
