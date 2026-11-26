/** Number of CSS `--track-N` accent slots defined in globals.css. */
export const TRACK_ACCENT_SLOT_COUNT = 6;

/**
 * Stable accent slot for a track identity within a project.
 *
 * Prefers the track's index in the sorted id list so sibling tracks get
 * distinct colors that still follow the track across reorders (unlike row
 * index, which stays glued to the vertical slot). Falls back to a hash of
 * the id when the project track list is unavailable.
 */
export function trackAccentSlot(
  trackId: string,
  projectTrackIds?: readonly string[],
): number {
  if (projectTrackIds && projectTrackIds.length > 0) {
    const sorted = [...projectTrackIds].sort((a, b) => a.localeCompare(b));
    const index = sorted.indexOf(trackId);
    if (index >= 0) {
      return index % TRACK_ACCENT_SLOT_COUNT;
    }
  }

  let hash = 0;
  for (let index = 0; index < trackId.length; index += 1) {
    hash = (hash * 31 + trackId.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % TRACK_ACCENT_SLOT_COUNT;
}

/** CSS custom property for the track's accent tile / clip tint. */
export function resolveTrackAccentColor(
  trackId: string,
  projectTrackIds?: readonly string[],
): string {
  return `var(--track-${trackAccentSlot(trackId, projectTrackIds)})`;
}
