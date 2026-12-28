import type { PointerEvent as ReactPointerEvent } from "react";
import type {
  BarRange,
  ClipId,
  Project,
  Selection,
  StoreAction,
  Track,
  TrackId,
} from "@composer/song";
import type { AutomationLaneUiSnapshot } from "@/lib/editor/automation-lane-ui-store";

export type TrackRowDensity = "compact" | "default" | "spacious";

export type TrackRowProps = {
  track: Track;
  index: number;
  isSelected: boolean;
  /** True while this track is the active reorder drag source. */
  isDragging: boolean;
  isAudible: boolean;
  /** Stable accent CSS color that follows the track across reorders. */
  accentColor: string;
  /** The color of the group the track is in, if any. */
  groupColor?: string;
  trackRowHeight: number;
  dispatch: (action: StoreAction) => void;
  onSelectTrack: (trackId: TrackId) => void;
  onOpenTrack: (trackId: TrackId) => void;
  onOpenDevices: (trackId: TrackId) => void;
  onBeginTrackDrag: (event: ReactPointerEvent<HTMLElement>, track: Track) => void;
  onCreateTrack?: (trackId: TrackId, kind: "midi" | "audio") => void;
  onDuplicateTrack?: (trackId: TrackId, includeContent: boolean) => void;
  onBounceTrack?: (trackId: TrackId) => void | Promise<void>;
  onDeleteUnusedTracks?: () => void;
  unusedTrackCount?: number;
  automationUi: AutomationLaneUiSnapshot;
  project: Pick<Project, "lengthBars" | "timeSignature">;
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

/** Selection payload when a group or the whole mix is opened. */
export function createSelectChannelSelection(
  channelId: string,
  barRange: BarRange | null,
): Selection {
  return { trackIds: [], clipIds: [], noteIds: [], barRange, channelId };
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

function automationUiEqual(
  left: AutomationLaneUiSnapshot,
  right: AutomationLaneUiSnapshot,
): boolean {
  if (left.visible !== right.visible) return false;
  if (left.visible === false && right.visible === false) return true;
  if (left.visible === false || right.visible === false) return false;
  if (left.channelId !== right.channelId || left.target !== right.target) return false;
  if (left.selectedPointIds.length !== right.selectedPointIds.length) return false;
  for (let index = 0; index < left.selectedPointIds.length; index += 1) {
    if (left.selectedPointIds[index] !== right.selectedPointIds[index]) return false;
  }
  return true;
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
    previous.isDragging === next.isDragging &&
    previous.isAudible === next.isAudible &&
    previous.accentColor === next.accentColor &&
    previous.groupColor === next.groupColor &&
    previous.trackRowHeight === next.trackRowHeight &&
    previous.dispatch === next.dispatch &&
    previous.onSelectTrack === next.onSelectTrack &&
    previous.onOpenTrack === next.onOpenTrack &&
    previous.onOpenDevices === next.onOpenDevices &&
    previous.onBeginTrackDrag === next.onBeginTrackDrag &&
    previous.onCreateTrack === next.onCreateTrack &&
    previous.onBounceTrack === next.onBounceTrack &&
    previous.onDuplicateTrack === next.onDuplicateTrack &&
    previous.onDeleteUnusedTracks === next.onDeleteUnusedTracks &&
    previous.unusedTrackCount === next.unusedTrackCount &&
    previous.project === next.project &&
    automationUiEqual(previous.automationUi, next.automationUi)
  );
}
