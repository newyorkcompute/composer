import type { TrackId } from "@composer/song";

export type TrackReorderPreviewSnapshot = {
  trackId: TrackId;
  fromIndex: number;
  toIndex: number;
  groupId?: string;
} | null;

let state: TrackReorderPreviewSnapshot = null;
let cachedSnapshot: TrackReorderPreviewSnapshot = null;
const listeners = new Set<() => void>();

function publish(next: TrackReorderPreviewSnapshot): void {
  if (
    state === null &&
    next === null
  ) {
    return;
  }
  if (
    state !== null &&
    next !== null &&
    state.trackId === next.trackId &&
    state.fromIndex === next.fromIndex &&
    state.toIndex === next.toIndex &&
    state.groupId === next.groupId
  ) {
    return;
  }

  state = next;
  cachedSnapshot = next === null ? null : { ...next };

  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Isolate listener failures from other subscribers.
    }
  }
}

export function subscribeTrackReorderPreview(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getTrackReorderPreviewSnapshot(): TrackReorderPreviewSnapshot {
  return cachedSnapshot;
}

export function setTrackReorderPreview(next: TrackReorderPreviewSnapshot): void {
  publish(next);
}

export function clearTrackReorderPreview(): void {
  publish(null);
}

export function resetTrackReorderPreviewStoreForTests(): void {
  state = null;
  cachedSnapshot = null;
  listeners.clear();
}
