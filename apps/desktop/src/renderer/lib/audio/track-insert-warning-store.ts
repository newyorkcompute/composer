import type { TrackInsertSlotId } from "@composer/desktop/shared/track-inserts";

export type StoredTrackInsertWarning = {
  trackId: string;
  slot: TrackInsertSlotId;
  message: string;
};

type WarningKey = `${string}:${TrackInsertSlotId}`;

const warnings = new Map<WarningKey, StoredTrackInsertWarning>();
const listeners = new Set<() => void>();
let storeVersion = 0;
const snapshotCache = new Map<string, { version: number; snapshot: StoredTrackInsertWarning[] }>();
const EMPTY_WARNINGS: StoredTrackInsertWarning[] = [];

function warningKey(trackId: string, slot: TrackInsertSlotId): WarningKey {
  return `${trackId}:${slot}`;
}

function invalidateSnapshotCache(): void {
  storeVersion += 1;
  snapshotCache.clear();
}

function emitChange(): void {
  invalidateSnapshotCache();
  for (const listener of listeners) listener();
}

/** Publish a bounded insert warning for a track slot. */
export function publishTrackInsertWarning(warning: StoredTrackInsertWarning): void {
  const key = warningKey(warning.trackId, warning.slot);
  const existing = warnings.get(key);
  if (existing?.message === warning.message) return;
  warnings.set(key, warning);
  emitChange();
}

/** Dismiss a warning shown in the FX popover. */
export function dismissTrackInsertWarning(
  trackId: string,
  slot: TrackInsertSlotId,
): void {
  if (!warnings.delete(warningKey(trackId, slot))) return;
  emitChange();
}

/** Clear a warning after successful slot recovery. */
export function clearTrackInsertWarning(
  trackId: string,
  slot: TrackInsertSlotId,
): void {
  dismissTrackInsertWarning(trackId, slot);
}

export function clearTrackInsertWarningsForTrack(trackId: string): void {
  let changed = false;
  for (const [key, warning] of warnings) {
    if (warning.trackId !== trackId) continue;
    warnings.delete(key);
    changed = true;
  }
  if (changed) emitChange();
}

export function clearAllTrackInsertWarnings(): void {
  if (warnings.size === 0) return;
  warnings.clear();
  emitChange();
}

export function getTrackInsertWarnings(trackId: string): StoredTrackInsertWarning[] {
  const cached = snapshotCache.get(trackId);
  if (cached?.version === storeVersion) {
    return cached.snapshot;
  }

  const snapshot = [...warnings.values()].filter((warning) => warning.trackId === trackId);
  const cachedSnapshot = snapshot.length > 0 ? snapshot : EMPTY_WARNINGS;
  snapshotCache.set(trackId, { version: storeVersion, snapshot: cachedSnapshot });
  return cachedSnapshot;
}

export function subscribeTrackInsertWarnings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reset store state (tests). */
export function resetTrackInsertWarningStoreForTests(): void {
  warnings.clear();
  emitChange();
}
