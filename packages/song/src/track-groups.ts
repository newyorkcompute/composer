import { TRACK_VOLUME_MAX_LINEAR } from "./track-volume";
import type { Project, Track, TrackGroup, TrackId } from "./types";

export function groupTracks(project: Pick<Project, "tracks">, groupId: string): Track[] {
  return project.tracks.filter((track) => track.groupId === groupId);
}

/** Keeps the tracks of a group together, and drops groups that have no tracks left. */
export function withTidyGroups(project: Project): Project {
  if (project.groups.length === 0) return project;
  const groups = project.groups.filter(({ id }) => groupTracks(project, id).length > 0);
  const known = new Set(groups.map(({ id }) => id));
  const placed = new Set<string>();
  const tracks = project.tracks.flatMap((track): Track[] => {
    if (!track.groupId) return [track];
    if (!known.has(track.groupId)) return [{ ...track, groupId: undefined }];
    if (placed.has(track.groupId)) return [];
    placed.add(track.groupId);
    return groupTracks(project, track.groupId);
  });
  const isTidy =
    groups.length === project.groups.length &&
    tracks.every((track, index) => track === project.tracks[index]);
  return isTidy ? project : { ...project, groups, tracks };
}

/** Makes a group of these tracks, or changes which tracks an existing one has. */
export function saveTrackGroup(
  project: Project,
  { id, name }: Pick<TrackGroup, "id" | "name">,
  trackIds: readonly TrackId[],
): Project {
  const members = new Set(trackIds);
  const tracks = project.tracks.map((track) => {
    if (members.has(track.id)) return { ...track, groupId: id };
    return track.groupId === id ? { ...track, groupId: undefined } : track;
  });
  const isNew = !project.groups.some((group) => group.id === id);
  const groups = isNew
    ? [
        ...project.groups,
        {
          id,
          name,
          volume: 1,
          mute: false,
          solo: false,
          collapsed: false,
          inserts: [],
          automation: [],
          colorSlot: tracks.find((track) => track.groupId === id)?.colorSlot ?? 0,
        },
      ]
    : project.groups.map((group) => (group.id === id ? { ...group, name } : group));
  return { ...project, tracks, groups };
}

export function ungroupTracks(project: Project, groupId: string): Project {
  return {
    ...project,
    groups: project.groups.filter(({ id }) => id !== groupId),
    tracks: project.tracks.map((track) =>
      track.groupId === groupId ? { ...track, groupId: undefined } : track,
    ),
  };
}

export function updateTrackGroup(
  project: Project,
  groupId: string,
  changes: Partial<Pick<TrackGroup, "name" | "volume" | "mute" | "collapsed">>,
): Project {
  const volume =
    changes.volume === undefined
      ? {}
      : { volume: Math.min(TRACK_VOLUME_MAX_LINEAR, Math.max(0, changes.volume)) };
  return {
    ...project,
    groups: project.groups.map((group) =>
      group.id === groupId ? { ...group, ...changes, ...volume } : group,
    ),
  };
}

/** Solos add up: the other tracks and groups keep theirs, and all that are soloed are heard. */
export function withSolo(project: Project, channelIds: readonly string[], solo: boolean): Project {
  const set = <T extends { id: string; solo: boolean }>(channel: T): T =>
    channelIds.includes(channel.id) ? { ...channel, solo } : channel;
  return { ...project, tracks: project.tracks.map(set), groups: project.groups.map(set) };
}
