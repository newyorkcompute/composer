import type { BarRange, Project, Track } from "@/lib/project";
import { trackHasSends } from "@/lib/project";
import type { TrackSummary } from "@composer/desktop/shared/composer-planner-schema";
import {
  MAX_CONTEXT_TRACKS,
  MAX_SELECTED_TRACK_IDS,
} from "@composer/desktop/shared/agent-bounds";

function clipOverlapsBarRange(
  clipStartBeat: number,
  clipDurationBeats: number,
  barRange: BarRange,
  timeSignature: Project["timeSignature"],
): boolean {
  const clipEnd = clipStartBeat + clipDurationBeats;
  const startBeat = barRange.startBar * timeSignature.beatsPerBar;
  const endBeat = barRange.endBar * timeSignature.beatsPerBar;
  return clipStartBeat < endBeat && clipEnd > startBeat;
}

/** Tuple sort: selected tracks always rank above non-selected. */
function trackPriorityTuple(
  track: Track,
  project: Project,
  scopedBarRange: BarRange | null,
  index: number,
): [number, number, number] {
  const selectedIndex = project.selection.trackIds.indexOf(track.id);
  if (selectedIndex >= 0) return [0, selectedIndex, index];

  const selectedClipIds = new Set(project.selection.clipIds);
  if (track.clips.some((clip) => selectedClipIds.has(clip.id))) {
    return [1, 0, index];
  }

  if (
    scopedBarRange &&
    track.clips.some((clip) =>
      clipOverlapsBarRange(
        clip.startBeat,
        clip.durationBeats,
        scopedBarRange,
        project.timeSignature,
      ),
    )
  ) {
    return [2, 0, index];
  }

  return [3, 0, index];
}

function comparePriority(
  a: [number, number, number],
  b: [number, number, number],
): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function buildContextTrackSummaries(
  project: Project,
  scopedBarRange: BarRange | null,
): {
  tracks: TrackSummary[];
  tracksTruncated: boolean;
  selectedTrackIds: string[];
  selectedTracksTruncated: boolean;
} {
  const ranked = project.tracks
    .map((track, index) => ({
      track,
      priority: trackPriorityTuple(track, project, scopedBarRange, index),
    }))
    .sort(
      (a, b) =>
        comparePriority(a.priority, b.priority) ||
        a.track.name.localeCompare(b.track.name),
    );

  const tracksTruncated = ranked.length > MAX_CONTEXT_TRACKS;
  const included = ranked.slice(0, MAX_CONTEXT_TRACKS);
  const includedIds = new Set(included.map(({ track }) => track.id));

  const tracks: TrackSummary[] = included
    .filter(({ track }) => trackHasSends(track))
    .map(({ track }) => {
      if (!trackHasSends(track)) {
        throw new Error("Expected source track");
      }
      return {
        id: track.id,
        name: track.name,
        kind: track.kind,
        clipCount: track.clips.length,
      };
    });

  const prioritizedSelected = project.selection.trackIds.filter((id) => includedIds.has(id));
  const selectedTracksTruncated = project.selection.trackIds.length > MAX_SELECTED_TRACK_IDS;
  const selectedTrackIds = prioritizedSelected.slice(0, MAX_SELECTED_TRACK_IDS);

  return {
    tracks,
    tracksTruncated,
    selectedTrackIds,
    selectedTracksTruncated,
  };
}
