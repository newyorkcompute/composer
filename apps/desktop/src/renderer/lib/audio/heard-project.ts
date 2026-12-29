import { withRecordedTiming, type Beat, type ClipId, type Project, type TrackId } from "@composer/song";

/** Some bars that play once, to listen to them. */
export interface HeardPart {
  startBeat: Beat;
  endBeat: Beat;
  /** Only these tracks are heard, or null for the whole song. */
  aloneTrackIds: readonly TrackId[] | null;
}

function withTracksAlone(project: Project, trackIds: readonly TrackId[]): Project {
  const alone = new Set(trackIds);
  return {
    ...project,
    tracks: project.tracks.map((track) => ({ ...track, solo: alone.has(track.id) })),
    groups: project.groups.map((group) => ({ ...group, solo: false })),
  };
}

/** The song as it plays while the user compares or listens to a part. Never saved. */
export function heardProject(
  project: Project,
  {
    clipHeardAsRecorded,
    heardPart,
  }: { clipHeardAsRecorded: ClipId | null; heardPart: HeardPart | null },
): Project {
  const timed =
    clipHeardAsRecorded === null ? project : withRecordedTiming(project, clipHeardAsRecorded);
  return heardPart?.aloneTrackIds ? withTracksAlone(timed, heardPart.aloneTrackIds) : timed;
}
