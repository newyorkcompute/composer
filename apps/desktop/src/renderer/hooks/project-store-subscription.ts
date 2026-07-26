import { resolveProject, type Project, type ProjectStore, type Selection } from "@/lib/project";

export type ProjectContentSnapshot = {
  readonly version: number;
  readonly store: ProjectStore;
  readonly project: Project;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
};

export type ProjectSelectionSnapshot = {
  readonly version: number;
  readonly selection: Selection;
};

export function contentSnapshotChanged(prev: ProjectStore, next: ProjectStore): boolean {
  return (
    prev.contentRevision !== next.contentRevision ||
    prev.preview !== next.preview ||
    prev.past.length !== next.past.length ||
    prev.future.length !== next.future.length ||
    prev.committed.id !== next.committed.id
  );
}

export function selectionSnapshotChanged(prev: ProjectStore, next: ProjectStore): boolean {
  return prev.committed.selection !== next.committed.selection;
}

export function createContentSnapshot(
  store: ProjectStore,
  canUndo: boolean,
  canRedo: boolean,
  version: number,
): ProjectContentSnapshot {
  return {
    version,
    store,
    project: resolveProject(store),
    canUndo,
    canRedo,
  };
}

export function createSelectionSnapshot(
  store: ProjectStore,
  version: number,
): ProjectSelectionSnapshot {
  return {
    version,
    selection: store.committed.selection,
  };
}

/** Overlay the latest selection onto a possibly stale content snapshot store. */
export function overlayStoreSelection(
  store: ProjectStore,
  selection: Selection,
): ProjectStore {
  if (store.committed.selection === selection) return store;
  return {
    ...store,
    committed: {
      ...store.committed,
      selection,
    },
  };
}

export class ProjectStoreSubscriptions {
  private contentVersion = 0;
  private selectionVersion = 0;
  private lastStore: ProjectStore;
  private contentSnapshot: ProjectContentSnapshot;
  private selectionSnapshot: ProjectSelectionSnapshot;
  private readonly contentListeners = new Set<() => void>();
  private readonly selectionListeners = new Set<() => void>();

  constructor(store: ProjectStore, canUndo: boolean, canRedo: boolean) {
    this.lastStore = store;
    this.contentSnapshot = createContentSnapshot(store, canUndo, canRedo, this.contentVersion);
    this.selectionSnapshot = createSelectionSnapshot(store, this.selectionVersion);
  }

  /**
   * Keep cached useSyncExternalStore snapshots in lockstep with React state.
   * Call during render (not in an effect) so getSnapshot never lags dispatch.
   */
  syncFromReact(next: ProjectStore, canUndo: boolean, canRedo: boolean): void {
    if (this.lastStore === next) return;
    this.update(this.lastStore, next, canUndo, canRedo);
    this.lastStore = next;
  }

  subscribeContent = (listener: () => void): (() => void) => {
    this.contentListeners.add(listener);
    return () => {
      this.contentListeners.delete(listener);
    };
  };

  subscribeSelection = (listener: () => void): (() => void) => {
    this.selectionListeners.add(listener);
    return () => {
      this.selectionListeners.delete(listener);
    };
  };

  getContentSnapshot = (): ProjectContentSnapshot => this.contentSnapshot;

  getSelectionSnapshot = (): ProjectSelectionSnapshot => this.selectionSnapshot;

  update(prev: ProjectStore, next: ProjectStore, canUndo: boolean, canRedo: boolean): void {
    let contentChanged = false;
    let selectionChanged = false;

    if (contentSnapshotChanged(prev, next)) {
      this.contentVersion += 1;
      this.contentSnapshot = createContentSnapshot(
        next,
        canUndo,
        canRedo,
        this.contentVersion,
      );
      contentChanged = true;
    }

    if (selectionSnapshotChanged(prev, next)) {
      this.selectionVersion += 1;
      this.selectionSnapshot = createSelectionSnapshot(next, this.selectionVersion);
      selectionChanged = true;
    }

    if (contentChanged) {
      for (const listener of this.contentListeners) listener();
    }
    if (selectionChanged) {
      for (const listener of this.selectionListeners) listener();
    }
  }
}
