import {
  beatsToBars,
  selectTakeInProject,
  withRecordedTiming,
  type Beat,
  type ClipId,
  type Project,
  type TrackId,
} from "@composer/song";

/** Another version of a clip that plays for now, to compare it with the song's. */
export interface ComparedClip {
  clipId: ClipId;
  /** One whole take by its number, or the clip without its timing edits. */
  hears: number | "recorded-timing";
}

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

function withComparedClip(project: Project, { clipId, hears }: ComparedClip): Project {
  return hears === "recorded-timing"
    ? withRecordedTiming(project, clipId)
    : selectTakeInProject(project, clipId, hears);
}

/** The song as it plays while the user compares or listens to a part. Never saved. */
export function heardProject(
  project: Project,
  { comparedClip, heardPart }: { comparedClip: ComparedClip | null; heardPart: HeardPart | null },
): Project {
  const compared = comparedClip ? withComparedClip(project, comparedClip) : project;
  if (!heardPart) return compared;
  const { aloneTrackIds, endBeat } = heardPart;
  return endingAt(aloneTrackIds ? withTracksAlone(compared, aloneTrackIds) : compared, endBeat);
}
