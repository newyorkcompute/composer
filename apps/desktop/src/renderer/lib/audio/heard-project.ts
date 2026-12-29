import { beatsToBars, withRecordedTiming, type Beat, type ClipId, type Project, type TrackId } from "@composer/song";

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

/** Ends the song where the part ends, so that an engine lets nothing after it through. */
function endingAt(project: Project, endBeat: Beat): Project {
  const lengthBars = Math.min(project.lengthBars, beatsToBars(endBeat, project.timeSignature));
  return { ...project, lengthBars };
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
  if (!heardPart) return timed;
  const { aloneTrackIds, endBeat } = heardPart;
  return endingAt(aloneTrackIds ? withTracksAlone(timed, aloneTrackIds) : timed, endBeat);
}
