import { trackVolumeDbToLinear, TRACK_VOLUME_MAX_LINEAR } from "@/lib/audio/track-volume";
import {
  createTrackInsert,
  TRACK_INSERT_LABELS,
  type TrackInserts,
} from "@composer/desktop/shared/track-inserts";
import type { Project, Sends, SharedEffect } from "./types";

/** The devices that make sense on their own bus, for several tracks at once. */
export const SHARED_EFFECT_TYPES = ["reverb", "delay"] as const;

const NEW_EFFECT_VOLUME_DB = -3;

/** Only the effect comes back from a shared one: the tracks already play their own sound. */
export function withoutDrySound(inserts: TrackInserts): TrackInserts {
  return inserts.map((insert) => ("wet" in insert ? { ...insert, wet: 1 } : insert));
}

export function createSharedEffect(
  type: (typeof SHARED_EFFECT_TYPES)[number],
  existing: readonly SharedEffect[],
): SharedEffect {
  const base = `Shared ${TRACK_INSERT_LABELS[type].toLowerCase()}`;
  const names = new Set(existing.map(({ name }) => name));
  let name = base;
  for (let number = 2; names.has(name); number += 1) name = `${base} ${number}`;
  return {
    id: `fx-${crypto.randomUUID()}`,
    name,
    mute: false,
    volume: trackVolumeDbToLinear(NEW_EFFECT_VOLUME_DB),
    inserts: withoutDrySound([createTrackInsert(type)]),
  };
}

type Sender = { id: string; name: string; sends?: Sends };

/** The tracks and groups, in the order of the arrangement, each group before its tracks. */
export function sendersOf({ tracks, groups }: Pick<Project, "tracks" | "groups">): Sender[] {
  return tracks.flatMap((track, index): Sender[] => {
    const group = groups.find(({ id }) => id === track.groupId);
    const isFirst = tracks[index - 1]?.groupId !== track.groupId;
    return group && isFirst ? [group, track] : [track];
  });
}

export function updateSharedEffect(
  project: Project,
  effectId: string,
  changes: Partial<Pick<SharedEffect, "mute" | "volume">>,
): Project {
  return {
    ...project,
    sharedEffects: project.sharedEffects.map((effect) => {
      if (effect.id !== effectId) return effect;
      const next = { ...effect, ...changes };
      return { ...next, volume: Math.min(TRACK_VOLUME_MAX_LINEAR, Math.max(0, next.volume)) };
    }),
  };
}

export function withSendAmount(sends: Sends = {}, effectId: string, amount: number): Sends {
  const { [effectId]: _previous, ...others } = sends;
  return amount > 0 ? { ...others, [effectId]: Math.min(1, amount) } : others;
}

/** Sets how much of a track or a group goes into a shared effect. Zero ends the send. */
export function withSend(
  project: Project,
  channelId: string,
  effectId: string,
  amount: number,
): Project {
  const set = <T extends { id: string; sends?: Sends }>(channel: T): T =>
    channel.id === channelId
      ? { ...channel, sends: withSendAmount(channel.sends, effectId, amount) }
      : channel;
  return { ...project, tracks: project.tracks.map(set), groups: project.groups.map(set) };
}

export function removeSharedEffect(project: Project, effectId: string): Project {
  const unused = sendersOf(project).reduce(
    (current, { id, sends }) =>
      sends?.[effectId] === undefined ? current : withSend(current, id, effectId, 0),
    project,
  );
  return {
    ...unused,
    sharedEffects: project.sharedEffects.filter(({ id }) => id !== effectId),
  };
}
