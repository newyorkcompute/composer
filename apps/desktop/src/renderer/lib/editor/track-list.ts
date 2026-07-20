import type {
  BarRange,
  ClipId,
  Selection,
  StoreAction,
  Track,
  TrackId,
} from "@/lib/project";

export type TrackRowDensity = "compact" | "default" | "spacious";

export type TrackRowProps = {
  track: Track;
  index: number;
  isSelected: boolean;
  isAudible: boolean;
  trackRowHeight: number;
  dispatch: (action: StoreAction) => void;
  onSelectTrack: (trackId: TrackId) => void;
  onOpenTrack: (trackId: TrackId) => void;
};

export function getTrackRowDensity(height: number): TrackRowDensity {
  if (height <= 40) return "compact";
  if (height >= 72) return "spacious";
  return "default";
}

/** Selection payload when a track header is clicked without changing bar range. */
export function createSelectTrackSelection(
  trackId: TrackId,
  barRange: BarRange | null,
): Selection {
  return {
    trackIds: [trackId],
    clipIds: [],
    noteIds: [],
    barRange,
  };
}

/**
 * Pick which clip to focus when opening the bottom editor from a track.
 * Prefers the clip under the playhead, then the first clip on the track.
 */
export function resolveClipIdForTrackOpen(
  track: Track,
  playheadBeat: number,
): ClipId | null {
  const atPlayhead = track.clips.find(
    (clip) =>
      playheadBeat >= clip.startBeat &&
      playheadBeat < clip.startBeat + clip.durationBeats,
  );
  if (atPlayhead) return atPlayhead.id;

  return track.clips[0]?.id ?? null;
}

/** Selection payload when a track is opened into the piano roll / audio editor. */
export function createOpenTrackSelection(
  track: Track,
  barRange: BarRange | null,
  playheadBeat: number,
): Selection {
  const clipId = resolveClipIdForTrackOpen(track, playheadBeat);
  return {
    trackIds: [track.id],
    clipIds: clipId ? [clipId] : [],
    noteIds: [],
    barRange,
  };
}

/** Compare row props so memoized rows skip unrelated store updates. */
export function areTrackRowPropsEqual(
  previous: TrackRowProps,
  next: TrackRowProps,
): boolean {
  return (
    previous.track === next.track &&
    previous.index === next.index &&
    previous.isSelected === next.isSelected &&
    previous.isAudible === next.isAudible &&
    previous.trackRowHeight === next.trackRowHeight &&
    previous.dispatch === next.dispatch &&
    previous.onSelectTrack === next.onSelectTrack &&
    previous.onOpenTrack === next.onOpenTrack
  );
}
