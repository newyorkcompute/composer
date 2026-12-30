import { sidechainTrackIdOf, type TrackInsert, type TrackInserts } from "./track-inserts";

interface Channel {
  id: string;
  inserts: TrackInserts;
}

/** The tracks that the devices of some channels listen to, and those that these listen to in turn. */
export function sidechainTracks<T extends Channel>(
  tracks: readonly T[],
  channels: readonly Pick<Channel, "inserts">[],
): T[] {
  const found = new Set<T>();
  const search = ({ inserts }: Pick<Channel, "inserts">) => {
    const wanted = new Set(inserts.map(sidechainTrackIdOf));
    for (const track of tracks) {
      if (!wanted.has(track.id) || found.has(track)) continue;
      found.add(track);
      search(track);
    }
  };
  channels.forEach(search);
  return tracks.filter((track) => found.has(track));
}

/** The tracks that a device on this channel can listen to without hearing itself. */
export function sidechainChoices<T extends Channel>(tracks: readonly T[], channelId: string): T[] {
  return tracks.filter(
    (track) =>
      track.id !== channelId && !sidechainTracks(tracks, [track]).some(({ id }) => id === channelId),
  );
}

export interface Sidechains<T extends Channel> {
  /** The tracks, each after the ones that its devices listen to. */
  order: T[];
  /**
   * The track that a device listens to. Null if there is none, if that track is gone, or if it
   * would go in a circle.
   */
  sourceOf(insert: TrackInsert): T | null;
}

export function lineUpSidechains<T extends Channel>(tracks: readonly T[]): Sidechains<T> {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const sourceOf = (insert: TrackInsert) => byId.get(sidechainTrackIdOf(insert) ?? "") ?? null;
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
