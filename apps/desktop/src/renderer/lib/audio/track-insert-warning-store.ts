export type StoredTrackInsertWarning = {
  trackId: string;
  insertId: string;
  message: string;
};

type WarningKey = `${string}:${string}`;

const warnings = new Map<WarningKey, StoredTrackInsertWarning>();
const listeners = new Set<() => void>();
const snapshotCache = new Map<string, StoredTrackInsertWarning[]>();

function warningKey(trackId: string, insertId: string): WarningKey {
  return `${trackId}:${insertId}`;
}

function emitChange(): void {
  snapshotCache.clear();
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
  let snapshot = snapshotCache.get(trackId);
  if (!snapshot) {
    snapshot = [...warnings.values()].filter((warning) => warning.trackId === trackId);
    snapshotCache.set(trackId, snapshot);
  }
  return snapshot;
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
