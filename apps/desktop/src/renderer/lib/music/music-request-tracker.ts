import {
  clearMusicProgressOwnership,
  unregisterMusicProgressOwnership,
} from "./music-progress-store";

const activeMusicRequestIds = new Set<string>();

export function trackMusicRequest(requestId: string): void {
  activeMusicRequestIds.add(requestId);
}

export function untrackMusicRequest(requestId: string): void {
  activeMusicRequestIds.delete(requestId);
}

/** False once the request finished or the user pressed Stop. */
export function isMusicRequestTracked(requestId: string): boolean {
  return activeMusicRequestIds.has(requestId);
}

export function getActiveMusicRequestId(): string | undefined {
  const ids = [...activeMusicRequestIds];
  return ids[ids.length - 1];
}

export function cancelTrackedMusicRequest(requestId: string): void {
  if (!activeMusicRequestIds.has(requestId)) {
    return;
  }
  activeMusicRequestIds.delete(requestId);
  unregisterMusicProgressOwnership(requestId);
  void window.composer.music.cancel(requestId);
}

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
