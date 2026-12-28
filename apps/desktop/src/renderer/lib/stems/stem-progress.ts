import { useSyncExternalStore } from "react";

export interface StemProgress {
  /** The split that is running, which Stop ends. */
  split: { requestId: string; fraction: number } | null;
  /** How much of the model is there while it downloads, from 0 to 1. */
  download: number | null;
}

let current: StemProgress = { split: null, download: null };
const listeners = new Set<() => void>();

export function setStemProgress(change: Partial<StemProgress>): void {
  current = { ...current, ...change };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How far splitting stems on this computer has come, and the one-time download it needs. */
export function useStemProgress(): StemProgress {
  return useSyncExternalStore(subscribe, () => current);
}

/** `short` is for where there is little room, and says the whole thing on hover. */
export function stemProgressLabel({
  split,
  download,
}: StemProgress): { short: string; full: string } | null {
  const label = (short: string, full: string, fraction: number) => {
    const percent = `${Math.floor(fraction * 100)}%`;
    return { short: `${short} · ${percent}`, full: `${full} · ${percent}` };
  };
  // A split waits for the download.
  if (download !== null) {
    return label("Model", "One-time download of the stem model", download);
  }
  return split && label("Splitting", "Splitting stems", split.fraction);
}
