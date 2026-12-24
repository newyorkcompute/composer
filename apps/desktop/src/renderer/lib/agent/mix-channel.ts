import { linearTrackVolumeToDb, TRACK_VOLUME_MAX_LINEAR } from "@composer/song/track-volume";
import type { Project, Sends, SharedEffect, Track, TrackGroup } from "@composer/song";
import type { TrackAutomationTarget } from "@composer/song/automation-targets";
import { MASTER_CHANNEL_ID, MASTER_CHANNEL_NAME } from "@composer/song/mix-channels";
import { getAutomationLane, type TrackAutomation } from "@composer/song/track-automation";
import type { TrackInsert, TrackInserts } from "@composer/song/track-inserts";

/** A track, a group, a shared effect or the whole mix, as the chat agent mixes it. */
export interface MixChannel {
  id: string;
  name: string;
  volume: number;
  maxVolume: number;
  inserts: TrackInserts;
  automation: TrackAutomation;
  locked: boolean;
  /** Only tracks have one. */
  pan?: number;
  /** Only tracks and groups play into shared effects. */
  sends?: Sends;
  /** The whole mix has no mute. */
  mute?: boolean;
}

/** An effect's settings, and whether it is on, in the words mixTracks uses. */
type EffectSummary = Omit<TrackInsert, "bypass"> & { enabled: boolean };

export interface ChannelMixSummary {
  volumeDb: number;
  pan?: number;
  /** In the order the sound runs through them. */
  effects: EffectSummary[];
  /** What an automation curve controls, so the fader or the effect's own setting does not. */
  automated: TrackAutomationTarget[];
  /** How much goes into each shared effect, 0 to 1. */
  sends?: Sends;
}

const NOT_A_TRACK = { maxVolume: TRACK_VOLUME_MAX_LINEAR, automation: [], locked: false };

export const trackChannel = (track: Track): MixChannel => ({
  ...track,
  maxVolume: TRACK_VOLUME_MAX_LINEAR,
  sends: track.sends ?? {},
});

export const groupChannel = (group: TrackGroup): MixChannel => ({
  ...NOT_A_TRACK,
  ...group,
  sends: group.sends ?? {},
});

export const effectChannel = (effect: SharedEffect): MixChannel => ({ ...NOT_A_TRACK, ...effect });

export const masterChannel = (project: Project): MixChannel => ({
  ...NOT_A_TRACK,
  id: MASTER_CHANNEL_ID,
  name: MASTER_CHANNEL_NAME,
  volume: project.masterVolume,
  maxVolume: 1,
  inserts: project.masterInserts,
});

export function findMixChannel(project: Project, channelId: string): MixChannel | undefined {
  return [
    ...project.tracks.map(trackChannel),
    ...project.groups.map(groupChannel),
    ...project.sharedEffects.map(effectChannel),
    masterChannel(project),
  ].find(({ id }) => id === channelId);
}

export function isAutomated(
  { automation }: Pick<MixChannel, "automation">,
  target: TrackAutomationTarget,
): boolean {
  const lane = getAutomationLane(automation, target);
  return Boolean(lane?.enabled && lane.points.length > 0);
}

/** The mix of a channel in the units the chat agent uses. */
export function summarizeMix(channel: MixChannel): ChannelMixSummary {
  return {
    volumeDb: Math.round(linearTrackVolumeToDb(channel.volume) * 10) / 10,
    ...(channel.pan !== undefined && { pan: channel.pan }),
    effects: channel.inserts.map(({ bypass, ...effect }) => ({ ...effect, enabled: !bypass })),
    automated: channel.automation
      .map(({ target }) => target)
      .filter((target) => isAutomated(channel, target)),
    ...(channel.sends && { sends: channel.sends }),
  };
}
