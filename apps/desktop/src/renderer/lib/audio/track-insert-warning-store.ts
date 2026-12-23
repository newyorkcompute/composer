export type StoredTrackInsertWarning = {
  trackId: string;
  insertId: string;
  message: string;
};

type WarningKey = `${string}:${string}`;

const warnings = new Map<WarningKey, StoredTrackInsertWarning>();
const listeners = new Set<() => void>();
let storeVersion = 0;
const snapshotCache = new Map<string, { version: number; snapshot: StoredTrackInsertWarning[] }>();
const EMPTY_WARNINGS: StoredTrackInsertWarning[] = [];

function warningKey(trackId: string, insertId: string): WarningKey {
  return `${trackId}:${insertId}`;
}

function invalidateSnapshotCache(): void {
  storeVersion += 1;
  snapshotCache.clear();
}

function emitChange(): void {
  invalidateSnapshotCache();
  for (const listener of listeners) listener();
}

/** Publish a bounded insert warning for one device. */
export function publishTrackInsertWarning(warning: StoredTrackInsertWarning): void {
  const key = warningKey(warning.trackId, warning.insertId);
  const existing = warnings.get(key);
  if (existing?.message === warning.message) return;
  warnings.set(key, warning);
  emitChange();
}

/** Clear a warning after successful recovery. */
export function clearTrackInsertWarning(
  trackId: string,
  insertId: string,
): void {
  if (warnings.delete(warningKey(trackId, insertId))) emitChange();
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
