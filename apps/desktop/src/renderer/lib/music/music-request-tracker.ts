const activeMusicRequestIds = new Set<string>();

export function trackMusicRequest(requestId: string): void {
  activeMusicRequestIds.add(requestId);
}

export function untrackMusicRequest(requestId: string): void {
  activeMusicRequestIds.delete(requestId);
}

export function cancelTrackedMusicRequests(): void {
  const requestIds = [...activeMusicRequestIds];
  for (const requestId of requestIds) {
    activeMusicRequestIds.delete(requestId);
    void window.composer.music.cancel(requestId);
  }
}

/** Test-only snapshot of in-flight renderer music request ids. */
export function getTrackedMusicRequestIdsForTest(): readonly string[] {
  return [...activeMusicRequestIds];
}
