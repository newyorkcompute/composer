import { useSyncExternalStore } from "react";

export interface StemProgress {
  requestId: string;
  step: "model" | "audio";
  /** From 0 to 1. */
  fraction: number;
}

let current: StemProgress | null = null;
const listeners = new Set<() => void>();

export function setStemProgress(progress: StemProgress | null): void {
  current = progress;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How far splitting stems on this computer has come, or null while nothing is being split. */
export function useStemProgress(): StemProgress | null {
  return useSyncExternalStore(subscribe, () => current);
}

export function stemProgressLabel({ step, fraction }: StemProgress): string {
  const percent = `${Math.floor(fraction * 100)}%`;
  return step === "model" ? `Getting the stem model · ${percent}` : `Splitting stems · ${percent}`;
}
