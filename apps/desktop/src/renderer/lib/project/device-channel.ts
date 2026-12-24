import { MASTER_CHANNEL_ID, MASTER_CHANNEL_NAME } from "@composer/desktop/shared/mix-channels";
import type { TrackInserts } from "@composer/desktop/shared/track-inserts";
import type { Project, Selection } from "./types";

/** Anything the sound runs through that can hold devices: a track, or the whole mix. */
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
  return project.tracks.find((track) => track.id === channelId) ?? null;
}

/** Selecting a track or a clip closes the channel that was open. */
export function withoutHiddenChannel(selection: Selection): Selection {
  if (selection.trackIds.length === 0 && selection.clipIds.length === 0) return selection;
  const { channelId: _channelId, ...rest } = selection;
  return rest;
}
