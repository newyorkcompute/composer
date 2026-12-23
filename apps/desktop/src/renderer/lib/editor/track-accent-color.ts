/** Number of CSS `--track-N` accent slots defined in globals.css. */
export const TRACK_ACCENT_SLOT_COUNT = 7;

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

type TrackClipsForHeaderAccent = {
  clips: ReadonlyArray<{ color?: string }>;
};

/**
 * Derives the track list icon color from arrangement clip colors when they
 * share a single explicit swatch (typical one-region tracks).
 */
export function deriveTrackHeaderAccentFromClips(
  track: TrackClipsForHeaderAccent,
): string | null {
  const { clips } = track;
  if (clips.length === 0) {
    return null;
  }

  if (clips.length === 1) {
    const onlyClip = clips[0]!;
    return onlyClip.color ?? null;
  }

  const explicitColors = clips
    .map((clip) => clip.color)
    .filter((color): color is string => color !== undefined);
  if (explicitColors.length !== clips.length) {
    return null;
  }

  const unique = new Set(explicitColors);
  if (unique.size === 1) {
    return explicitColors[0]!;
  }

  return null;
}

/** Track header tile color: shared clip swatch when unambiguous, else stable accent. */
export function resolveTrackHeaderAccentColor(
  track: TrackClipsForHeaderAccent & { id: string },
  projectTrackIds?: readonly string[],
): string {
  return (
    deriveTrackHeaderAccentFromClips(track) ??
    resolveTrackAccentColor(track.id, projectTrackIds)
  );
}

/** The header color of the track with this id, or undefined when it is gone. */
export function findTrackHeaderAccentColor(
  trackId: string | undefined,
  tracks: ReadonlyArray<TrackClipsForHeaderAccent & { id: string }>,
): string | undefined {
  const track = tracks.find((candidate) => candidate.id === trackId);
  return track && resolveTrackHeaderAccentColor(track, tracks.map((candidate) => candidate.id));
}
