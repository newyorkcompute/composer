"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";
import {
  createInitialStore,
  projectReducer,
  resolveProject,
  type ProjectStore,
  type StoreAction,
} from "@/lib/project";

interface ProjectStoreContextValue {
  store: ProjectStore;
  project: ReturnType<typeof resolveProject>;
  dispatch: (action: StoreAction) => void;
  canUndo: boolean;
  canRedo: boolean;
}

const ProjectStoreContext = createContext<ProjectStoreContextValue | null>(null);

export function ProjectStoreProvider({ children }: { children: ReactNode }) {
  const [store, dispatch] = useReducer(projectReducer, undefined, createInitialStore);

  const value = useMemo<ProjectStoreContextValue>(
    () => ({
      store,
      project: resolveProject(store),
      dispatch,
      canUndo: store.past.length > 0,
      canRedo: store.future.length > 0,
    }),
    [store],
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
