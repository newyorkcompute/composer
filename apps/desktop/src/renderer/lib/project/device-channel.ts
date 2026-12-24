import { MASTER_CHANNEL_ID, MASTER_CHANNEL_NAME } from "@composer/desktop/shared/mix-channels";
import { withoutOrphanedLanes } from "@composer/desktop/shared/track-automation";
import type { TrackInserts } from "@composer/desktop/shared/track-inserts";
import { withoutDrySound } from "./shared-effects";
import type { Project, Selection } from "./types";

/** Anything the sound runs through that can hold devices: a track, a group, a shared effect, or the whole mix. */
export interface DeviceChannel {
  id: string;
  name: string;
  inserts: TrackInserts;
  locked: boolean;
}

export function findDeviceChannel(project: Project, channelId: string): DeviceChannel | null {
  if (channelId === MASTER_CHANNEL_ID) {
    return {
      id: MASTER_CHANNEL_ID,
      name: MASTER_CHANNEL_NAME,
      inserts: project.masterInserts,
      locked: false,
    };
  }
  const group = project.groups.find(({ id }) => id === channelId);
  if (group) return { ...group, locked: false };
  const effect = project.sharedEffects.find(({ id }) => id === channelId);
  if (effect) return { ...effect, locked: false };
  return project.tracks.find((track) => track.id === channelId) ?? null;
}

/** What the devices of a channel work on, or where its sound goes next. */
export function describeChannel(
  { tracks, groups, sharedEffects }: Project,
  channelId: string,
): string {
  if (channelId === MASTER_CHANNEL_ID) return "Effects on the whole mix";
  if (groups.some(({ id }) => id === channelId)) return "Effects on the group";
  if (sharedEffects.some(({ id }) => id === channelId)) return "Shared by several tracks";
  const track = tracks.find(({ id }) => id === channelId);
  const group = groups.find(({ id }) => id === track?.groupId);
  return group
    ? `Goes into ${group.name}, then ${MASTER_CHANNEL_NAME}`
    : `Goes into ${MASTER_CHANNEL_NAME}`;
}

export function withChannelInserts(
  project: Project,
  channelId: string,
  inserts: TrackInserts,
): Project {
  if (channelId === MASTER_CHANNEL_ID) return { ...project, masterInserts: inserts };
  const set = <T extends { id: string; inserts: TrackInserts }>(channel: T): T =>
    channel.id === channelId ? { ...channel, inserts } : channel;
  return {
    ...project,
    tracks: project.tracks.map((track) =>
      track.id === channelId
        ? { ...track, inserts, automation: withoutOrphanedLanes(track.automation, inserts) }
        : track,
    ),
    groups: project.groups.map(set),
    sharedEffects: project.sharedEffects.map((effect) =>
      effect.id === channelId ? { ...effect, inserts: withoutDrySound(inserts) } : effect,
    ),
  };
}

/** Selecting a track or a clip closes the channel that was open. */
export function withoutHiddenChannel(selection: Selection): Selection {
  if (selection.trackIds.length === 0 && selection.clipIds.length === 0) return selection;
  const { channelId: _channelId, ...rest } = selection;
  return rest;
}
