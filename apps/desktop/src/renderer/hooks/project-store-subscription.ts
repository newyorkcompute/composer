import { resolveProject, type Project, type ProjectStore, type Selection } from "@composer/song";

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
    prev.committed.id !== next.committed.id ||
    prev.committed.name !== next.committed.name ||
    // Opening a project. It can share its id and name with the one that was open.
    prev.committed.tracks !== next.committed.tracks ||
    // Folding a group, which is not an edit.
    prev.committed.groups !== next.committed.groups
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
  private pendingContentNotify = false;
  private pendingSelectionNotify = false;
  private readonly contentListeners = new Set<() => void>();
  private readonly selectionListeners = new Set<() => void>();

  constructor(store: ProjectStore, canUndo: boolean, canRedo: boolean) {
    this.lastStore = store;
    this.contentSnapshot = createContentSnapshot(store, canUndo, canRedo, this.contentVersion);
    this.selectionSnapshot = createSelectionSnapshot(store, this.selectionVersion);
  }

  /**
   * Keep cached useSyncExternalStore snapshots in lockstep with React state.
   * Call during render so getSnapshot never lags dispatch. Flush listeners
   * after commit so subscribers are not updated while the provider renders.
   */
  syncFromReact(next: ProjectStore, canUndo: boolean, canRedo: boolean): void {
    if (this.lastStore === next) return;
    this.applySnapshotUpdates(this.lastStore, next, canUndo, canRedo);
    this.lastStore = next;
  }

  /** Notify subscribers after the provider commit (layout effect). */
  flushNotifications(): void {
    const notifyContent = this.pendingContentNotify;
    const notifySelection = this.pendingSelectionNotify;
    this.pendingContentNotify = false;
    this.pendingSelectionNotify = false;
    if (notifyContent) {
      for (const listener of this.contentListeners) listener();
    }
    if (notifySelection) {
      for (const listener of this.selectionListeners) listener();
    }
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
    this.applySnapshotUpdates(prev, next, canUndo, canRedo);
    this.flushNotifications();
  }

  private applySnapshotUpdates(
    prev: ProjectStore,
    next: ProjectStore,
    canUndo: boolean,
    canRedo: boolean,
  ): void {
    if (contentSnapshotChanged(prev, next)) {
      this.contentVersion += 1;
      this.contentSnapshot = createContentSnapshot(
        next,
        canUndo,
        canRedo,
        this.contentVersion,
      );
      this.pendingContentNotify = true;
    }

    if (selectionSnapshotChanged(prev, next)) {
      this.selectionVersion += 1;
      this.selectionSnapshot = createSelectionSnapshot(next, this.selectionVersion);
      this.pendingSelectionNotify = true;
    }
  }
}
