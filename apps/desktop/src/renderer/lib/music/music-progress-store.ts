import {
  parseMusicProgressEvent,
  type MusicProgressEvent,
} from "../../../shared/music-progress-schema";

type StoreListener = () => void;

type MusicProgressStoreState = {
  progressByRequestId: Map<string, MusicProgressEvent>;
  ownedRequestIds: Set<string>;
  activeRequestId?: string;
};

const storeState: MusicProgressStoreState = {
  progressByRequestId: new Map(),
  ownedRequestIds: new Set(),
};

const listeners = new Set<StoreListener>();
let unsubscribeIpc: (() => void) | null = null;
let cachedSnapshot: MusicProgressEvent | null = null;

function getActiveProgressEvent(): MusicProgressEvent | null {
  const activeRequestId =
    storeState.activeRequestId ?? [...storeState.ownedRequestIds].at(-1);
  if (!activeRequestId) {
    return null;
  }
  return storeState.progressByRequestId.get(activeRequestId) ?? null;
}

function refreshCachedSnapshot(): void {
  cachedSnapshot = getActiveProgressEvent();
}

function emitStoreChange(): void {
  refreshCachedSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

function maybeUnsubscribeIpc(): void {
  if (listeners.size > 0 || storeState.ownedRequestIds.size > 0) {
    return;
  }
  unsubscribeIpc?.();
  unsubscribeIpc = null;
}

function ensureIpcSubscription(): void {
  if (unsubscribeIpc) {
    return;
  }
  unsubscribeIpc = window.composer.music.onProgress((event) => {
    if (!storeState.ownedRequestIds.has(event.requestId)) {
      return;
    }
    const parsed = parseMusicProgressEvent(event);
    storeState.progressByRequestId.set(parsed.requestId, parsed);
    emitStoreChange();
    if (parsed.phase === "complete") {
      storeState.progressByRequestId.delete(parsed.requestId);
      storeState.ownedRequestIds.delete(parsed.requestId);
      if (storeState.activeRequestId === parsed.requestId) {
        storeState.activeRequestId = [...storeState.ownedRequestIds].at(-1);
      }
      emitStoreChange();
      maybeUnsubscribeIpc();
    }
  });
}

export function subscribeMusicProgressStore(listener: StoreListener): () => void {
  ensureIpcSubscription();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    maybeUnsubscribeIpc();
  };
}

export function getMusicProgressStoreSnapshot(): MusicProgressEvent | null {
  return cachedSnapshot;
}

export function registerMusicProgressOwnership(requestId: string): void {
  ensureIpcSubscription();
  storeState.ownedRequestIds.add(requestId);
  storeState.activeRequestId = requestId;
  emitStoreChange();
}

export function unregisterMusicProgressOwnership(requestId: string): void {
  storeState.ownedRequestIds.delete(requestId);
  storeState.progressByRequestId.delete(requestId);
  if (storeState.activeRequestId === requestId) {
    storeState.activeRequestId = [...storeState.ownedRequestIds].at(-1);
  }
  emitStoreChange();
  maybeUnsubscribeIpc();
}

export function clearMusicProgressOwnership(): void {
  storeState.ownedRequestIds.clear();
  storeState.progressByRequestId.clear();
  storeState.activeRequestId = undefined;
  emitStoreChange();
  maybeUnsubscribeIpc();
}

export function getMusicProgressForRequest(
  requestId: string,
): MusicProgressEvent | undefined {
  return storeState.progressByRequestId.get(requestId);
}

/** Test-only snapshot of owned request ids. */
export function getOwnedMusicProgressRequestIdsForTest(): readonly string[] {
  return [...storeState.ownedRequestIds];
}

/** Test-only snapshot of active request id. */
export function getActiveMusicProgressRequestIdForTest(): string | undefined {
  return storeState.activeRequestId;
}

/** Test-only reset for isolated tests. */
export function resetMusicProgressStoreForTest(): void {
  storeState.progressByRequestId.clear();
  storeState.ownedRequestIds.clear();
  storeState.activeRequestId = undefined;
  cachedSnapshot = null;
  listeners.clear();
  unsubscribeIpc?.();
  unsubscribeIpc = null;
}
