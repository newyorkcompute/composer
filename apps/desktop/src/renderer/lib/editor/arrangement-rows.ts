import type { Project, SharedEffect, Track, TrackGroup, TrackId } from "@composer/song";

/** One line of the arrangement. A group has its own, above its tracks. Shared effects come last. */
export type ArrangementRow = TrackOrGroupRow | { kind: "effect"; effect: SharedEffect };

type TrackOrGroupRow =
  | { kind: "group"; group: TrackGroup }
  | { kind: "track"; track: Track; trackIndex: number; group?: TrackGroup };

type TracksAndGroups = Pick<Project, "tracks" | "groups">;

/** What the arrangement shows, top to bottom. The tracks of a folded group are left out. */
export function arrangementRows(
  project: TracksAndGroups & Pick<Project, "sharedEffects">,
): ArrangementRow[] {
  return [
    ...trackAndGroupRows(project),
    ...project.sharedEffects.map((effect) => ({ kind: "effect" as const, effect })),
  ];
}

function trackAndGroupRows({ tracks, groups }: TracksAndGroups): TrackOrGroupRow[] {
  const rows: TrackOrGroupRow[] = [];
  const shown = new Set<string>();
  tracks.forEach((track, trackIndex) => {
    const group = groups.find(({ id }) => id === track.groupId);
    if (group && !shown.has(group.id)) {
      shown.add(group.id);
      rows.push({ kind: "group", group });
    }
    if (!group?.collapsed) rows.push({ kind: "track", track, trackIndex, group });
  });
  return rows;
}

/** The row a track is in, or -1 while its group is folded. */
export function rowOfTrack(rows: readonly ArrangementRow[], trackId: TrackId): number {
  return rows.findIndex((row) => row.kind === "track" && row.track.id === trackId);
}

export function trackAtRow(rows: readonly ArrangementRow[], rowIndex: number): Track | null {
  const row = rows[rowIndex];
  return row?.kind === "track" ? row.track : null;
}

export type TrackDrop = { toIndex: number; groupId?: string };

/**
 * Where a track lands when it is dropped below `slotBelow` other rows. Between the tracks of
 * a group it joins the group. Under the last one it stays out, unless it came from that
 * group. Below all the tracks, beside the shared effects, it becomes the last track.
 */
export function resolveTrackDrop(
  project: TracksAndGroups,
  trackId: TrackId,
  slotBelow: number,
): TrackDrop {
  const dragged = project.tracks.find(({ id }) => id === trackId);
  const otherRows = trackAndGroupRows(project).filter(
    (row) => row.kind !== "track" || row.track.id !== trackId,
  );
  const slot = Math.min(slotBelow, otherRows.length);
  const above = otherRows[slot - 1];
  const below = otherRows[slot];

  const otherTracks = project.tracks.filter(({ id }) => id !== trackId);
  const firstBelow =
    below?.kind === "group"
      ? project.tracks.find(({ groupId }) => groupId === below.group.id)
      : below?.track;
  // Its own group is below, with no other tracks: it stays in place.
  const toIndex = firstBelow
    ? (firstBelow === dragged ? project.tracks : otherTracks).indexOf(firstBelow)
    : otherTracks.length;

  if (below?.kind === "track" && below.track.groupId) {
    return { toIndex, groupId: below.track.groupId };
  }
  const groupAbove = above?.kind === "track" ? above.track.groupId : above?.group.id;
  const stays = groupAbove !== undefined && groupAbove === dragged?.groupId;
  return { toIndex, groupId: stays ? groupAbove : undefined };
}
