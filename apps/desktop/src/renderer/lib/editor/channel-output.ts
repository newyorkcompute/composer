import type { Project, StoreAction } from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { TRACK_VOLUME_MAX_DB } from "@composer/song/track-volume";

export interface ChannelOutput {
  volume: number;
  /** The whole mix can only be turned down. */
  maxDb: number;
  setVolume: (volume: number) => StoreAction;
}

/** How loud a track, a group, a shared effect or the whole mix leaves, and how to change that. */
export function channelOutput(project: Project, channelId: string): ChannelOutput {
  if (channelId === MASTER_CHANNEL_ID) {
    return {
      volume: project.masterVolume,
      maxDb: 0,
      setVolume: (volume) => ({ type: "SET_MASTER_VOLUME", volume }),
    };
  }
  const maxDb = TRACK_VOLUME_MAX_DB;
  const group = project.groups.find(({ id }) => id === channelId);
  if (group) {
    return {
      volume: group.volume,
      maxDb,
      setVolume: (volume) => ({
        type: "UPDATE_TRACK_GROUP",
        groupId: channelId,
        changes: { volume },
      }),
    };
  }
  const effect = project.sharedEffects.find(({ id }) => id === channelId);
  if (effect) {
    return {
      volume: effect.volume,
      maxDb,
      setVolume: (volume) => ({
        type: "UPDATE_SHARED_EFFECT",
        effectId: channelId,
        changes: { volume },
      }),
    };
  }
  return {
    volume: project.tracks.find(({ id }) => id === channelId)?.volume ?? 1,
    maxDb,
    setVolume: (volume) => ({ type: "SET_TRACK_VOLUME", trackId: channelId, volume }),
  };
}
