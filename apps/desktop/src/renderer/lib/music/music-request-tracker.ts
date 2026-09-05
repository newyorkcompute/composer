const activeMusicRequestIds = new Set<string>();

export function trackMusicRequest(requestId: string): void {
  activeMusicRequestIds.add(requestId);
}

export function untrackMusicRequest(requestId: string): void {
  activeMusicRequestIds.delete(requestId);
}

export function getActiveMusicRequestId(): string | undefined {
  const ids = [...activeMusicRequestIds];
  return ids[ids.length - 1];
}

import { clearMusicProgressOwnership } from "./music-progress-store";

export function cancelTrackedMusicRequests(): void {
  const requestIds = [...activeMusicRequestIds];
  for (const requestId of requestIds) {
    activeMusicRequestIds.delete(requestId);
    void window.composer.music.cancel(requestId);
  }
  clearMusicProgressOwnership();
}

/** Test-only snapshot of in-flight renderer music request ids. */
export function getTrackedMusicRequestIdsForTest(): readonly string[] {
  return [...activeMusicRequestIds];
}
