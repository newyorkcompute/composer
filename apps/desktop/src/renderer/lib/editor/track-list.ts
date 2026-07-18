import type { BarRange, Selection, StoreAction, Track, TrackId } from "@/lib/project";

export type TrackRowDensity = "compact" | "default" | "spacious";

export type TrackRowProps = {
  track: Track;
  index: number;
  isSelected: boolean;
  isAudible: boolean;
  trackRowHeight: number;
  dispatch: (action: StoreAction) => void;
  onSelectTrack: (trackId: TrackId) => void;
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
    previous.onSelectTrack === next.onSelectTrack
  );
}
