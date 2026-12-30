import { MASTER_CHANNEL_ID } from "./mix-channels";
import type { Sends, SharedEffect, TrackGroup } from "./types";
import { lineUpSidechains } from "./sidechains";
import { activeInserts, type TrackInsert, type TrackInserts } from "./track-inserts";

/** Everything that decides which way sound takes to the whole mix. */
export interface MixPaths {
  tracks: readonly { id: string; inserts: TrackInserts; groupId?: string; sends?: Sends }[];
  groups: readonly Pick<TrackGroup, "id" | "inserts" | "sends">[];
  sharedEffects: readonly Pick<SharedEffect, "id" | "inserts">[];
  masterInserts: TrackInserts;
}

export interface MixTiming {
  /** How long to hold back what one channel plays into another, so that it is in time there. */
  waitBetween(fromId: string, toId: string): number;
  /** How late sound gets to a channel. */
  arrivalAt(channelId: string): number;
  /** How late sound comes out of the devices of a channel. */
  departureFrom(channelId: string): number;
  /** How late the whole mix comes out. */
  latency: number;
}

/** The devices of one channel, and when sound gets to them. */
interface DevicePath<T> {
  inserts: TrackInserts;
  /** When sound gets to the first one. */
  arrivesAt: number;
  /** How long a device holds the sound back. */
  latencyOf: (insert: TrackInsert) => number;
  /** The track that a device listens to, or null. */
  sourceOf: (insert: TrackInsert) => T | null;
  departureFrom: MixTiming["departureFrom"];
}

export interface DeviceStop<T> {
  insert: TrackInsert;
  /** How late the sound gets to it. */
  arrivesAt: number;
  /**
   * The track that it listens to, and how much earlier that comes out of its devices. Below zero,
   * the sound waits for that track, and `arrivesAt` has that wait in it.
   */
  sidechain?: { source: T; ahead: number };
}

/** When sound gets to each device of a channel that is on, and when it has passed them all. */
export function passDevices<T extends { id: string }>({
  inserts,
  arrivesAt,
  latencyOf,
  sourceOf,
  departureFrom,
}: DevicePath<T>): { stops: DeviceStop<T>[]; departsAt: number } {
  let now = arrivesAt;
  const stops = activeInserts(inserts).map((insert) => {
    const source = sourceOf(insert);
    const ahead = source ? now - departureFrom(source.id) : 0;
    now += Math.max(0, -ahead);
    const stop = { insert, arrivesAt: now, ...(source && { sidechain: { source, ahead } }) };
    now += latencyOf(insert);
    return stop;
  });
  return { stops, departsAt: now };
}

/**
 * Some devices and instruments hold their sound back, to look ahead in it. This finds how long
 * everything else has to wait, so that all channels stay in time wherever they meet. The times are
 * in the unit of `latencyOf`, which tells how long a channel with these devices holds its sound
 * back in the engine at hand. By then the timing knows when sound arrives there, and all about the
 * tracks that its devices listen to.
 */
export function lineUpMix(
  { tracks, groups, sharedEffects, masterInserts }: MixPaths,
  latencyOf: (
    inserts: TrackInserts,
    channelId: string,
    timing: Pick<MixTiming, "arrivalAt" | "departureFrom">,
  ) => number,
): MixTiming {
  const arrivals = new Map<string, number>();
  const departures = new Map<string, number>();
  const arrivalAt = (id: string) => arrivals.get(id) ?? 0;
  const departureFrom = (id: string) => departures.get(id) ?? 0;

  const pass = (id: string, inserts: TrackInserts, targets: readonly string[]) => {
    const departure = arrivalAt(id) + latencyOf(inserts, id, { arrivalAt, departureFrom });
    departures.set(id, departure);
    for (const target of targets) arrivals.set(target, Math.max(arrivalAt(target), departure));
    return departure;
  };

  // Each kind only plays into the ones after it, so its own arrival is known by its turn.
  const groupIds = new Set(groups.map(({ id }) => id));
  for (const { id, inserts, groupId, sends } of lineUpSidechains(tracks).order) {
    const destination = groupId !== undefined && groupIds.has(groupId) ? groupId : MASTER_CHANNEL_ID;
    pass(id, inserts, [destination, ...Object.keys(sends ?? {})]);
  }
  for (const { id, inserts, sends } of groups) {
    pass(id, inserts, [MASTER_CHANNEL_ID, ...Object.keys(sends ?? {})]);
  }
  for (const { id, inserts } of sharedEffects) pass(id, inserts, [MASTER_CHANNEL_ID]);

  return {
    arrivalAt,
    departureFrom,
    waitBetween: (fromId, toId) => Math.max(0, arrivalAt(toId) - departureFrom(fromId)),
    latency: pass(MASTER_CHANNEL_ID, masterInserts, []),
  };
}
