const STORAGE_KEY = "composer.recordingInputId";
const listeners = new Set<() => void>();

/** The microphone chosen in Settings. Null means the system default. */
export function getRecordingInputId(): string | null {
  return localStorage.getItem(STORAGE_KEY);
}

export function setRecordingInputId(deviceId: string | null): void {
  if (deviceId === null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, deviceId);
  for (const listener of listeners) listener();
}

/** Calls back when another microphone is chosen. */
export function onRecordingInputChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
