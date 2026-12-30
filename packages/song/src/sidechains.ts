import type { TrackInsert, TrackInserts } from "./track-inserts";

interface Channel {
  id: string;
  inserts: TrackInserts;
}

const listensTo = (insert: TrackInsert) =>
  insert.type === "plugin" ? insert.sidechainTrackId : undefined;

/** The tracks that the plugins of some channels listen to, and those that these listen to in turn. */
export function sidechainTracks<T extends Channel>(
  tracks: readonly T[],
  channels: readonly Pick<Channel, "inserts">[],
): T[] {
  const found = new Set<T>();
  const search = ({ inserts }: Pick<Channel, "inserts">) => {
    const wanted = new Set(inserts.map(listensTo));
    for (const track of tracks) {
      if (!wanted.has(track.id) || found.has(track)) continue;
      found.add(track);
      search(track);
    }
  };
  channels.forEach(search);
  return tracks.filter((track) => found.has(track));
}

/** The tracks that a plugin on this channel can listen to without hearing itself. */
export function sidechainChoices<T extends Channel>(tracks: readonly T[], channelId: string): T[] {
  return tracks.filter(
    (track) =>
      track.id !== channelId && !sidechainTracks(tracks, [track]).some(({ id }) => id === channelId),
  );
}

export interface Sidechains<T extends Channel> {
  /** The tracks, each after the ones that its plugins listen to. */
  order: T[];
  /**
   * The track that a device listens to. Null if there is none, if that track is gone, or if it
   * would go in a circle.
   */
  sourceOf(insert: TrackInsert): T | null;
}

export function lineUpSidechains<T extends Channel>(tracks: readonly T[]): Sidechains<T> {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const sourceOf = (insert: TrackInsert) => byId.get(listensTo(insert) ?? "") ?? null;
  const circular = new Set<TrackInsert>();
  const started = new Set<T>();
  const order = new Set<T>();
  const add = (track: T) => {
    if (started.has(track)) return;
    started.add(track);
    for (const insert of track.inserts) {
      const source = sourceOf(insert);
      if (!source) continue;
      add(source);
      if (!order.has(source)) circular.add(insert);
    }
    order.add(track);
  };
  tracks.forEach(add);
  return {
    order: [...order],
    sourceOf: (insert) => (circular.has(insert) ? null : sourceOf(insert)),
  };
}
