import type { Project, Track } from "@/lib/project";

/** Number of CSS `--track-N` accent slots defined in globals.css. */
export const TRACK_ACCENT_SLOT_COUNT = 7;

/** CSS custom property for the track's saved color. The project store gives every track one. */
export function resolveTrackAccentColor(track: { colorSlot?: number }): string {
  return `var(--track-${(track.colorSlot ?? 0) % TRACK_ACCENT_SLOT_COUNT})`;
}

type TrackClipsForHeaderAccent = {
  clips: ReadonlyArray<{ color?: string }>;
};

type TrackForHeaderAccent = TrackClipsForHeaderAccent & { colorSlot?: number };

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

/** Track header tile color: shared clip swatch when unambiguous, else the track's own color. */
export function resolveTrackHeaderAccentColor(track: TrackForHeaderAccent): string {
  return deriveTrackHeaderAccentFromClips(track) ?? resolveTrackAccentColor(track);
}

/** The color of what the bottom panel shows. The whole mix has none. */
export function detailAccentColor(
  { groups }: Pick<Project, "groups">,
  { track, mixChannel }: { track: Track | null; mixChannel: { id: string } | null },
): string | undefined {
  if (!mixChannel) return track ? resolveTrackHeaderAccentColor(track) : undefined;
  const group = groups.find(({ id }) => id === mixChannel.id);
  return group && resolveTrackAccentColor(group);
}

/** The header color of the track with this id, or undefined when it is gone. */
export function findTrackHeaderAccentColor(
  trackId: string | undefined,
  tracks: ReadonlyArray<TrackForHeaderAccent & { id: string }>,
): string | undefined {
  const track = tracks.find((candidate) => candidate.id === trackId);
  return track && resolveTrackHeaderAccentColor(track);
}
