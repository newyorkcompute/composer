import { MASTER_CHANNEL_ID, MASTER_CHANNEL_NAME } from "./mix-channels";
import { volumeTargetOf } from "./automation-targets";
import { followFader, withoutOrphanedLanes, type TrackAutomation } from "./track-automation";
import type { PluginSound, TrackInserts } from "./track-inserts";
import { withoutDrySound } from "./shared-effects";
import type { ChannelMix, Project, Selection, TrackGroup } from "./types";

/** Anything the sound runs through that can hold devices: a track, a group, a shared effect, or the whole mix. */
export interface DeviceChannel {
  id: string;
  name: string;
  volume: number;
  /** Only tracks have one. */
  pan?: number;
  inserts: TrackInserts;
  /** What plays the notes of a track, unless that is one of Composer's own instruments. */
  plugin?: PluginSound;
  /** Shared effects have none. */
  automation?: TrackAutomation;
  locked: boolean;
}

/** Anything with curves that move its settings: a track, a group, or the whole mix. */
export type AutomationChannel = DeviceChannel & { automation: TrackAutomation };

export function masterChannel({
  masterVolume,
  masterInserts,
  masterAutomation,
}: Pick<Project, "masterVolume" | "masterInserts" | "masterAutomation">): AutomationChannel {
  return {
    id: MASTER_CHANNEL_ID,
    name: MASTER_CHANNEL_NAME,
    volume: masterVolume,
    inserts: masterInserts,
    automation: masterAutomation,
    locked: false,
  };
}

export const groupChannel = (group: TrackGroup): AutomationChannel => ({ ...group, locked: false });

/** Every channel that can have curves. */
export function automationChannels(project: Project): AutomationChannel[] {
  return [...project.tracks, ...project.groups.map(groupChannel), masterChannel(project)];
}

export function findAutomationChannel(
  project: Project,
  channelId: string,
): AutomationChannel | undefined {
  return automationChannels(project).find(({ id }) => id === channelId);
}

export function findDeviceChannel(project: Project, channelId: string): DeviceChannel | null {
  return deviceChannels(project).find(({ id }) => id === channelId) ?? null;
}

/** Every channel that can hold devices. */
export function deviceChannels(project: Project): DeviceChannel[] {
  const shared = project.sharedEffects.map((effect) => ({ ...effect, locked: false }));
  return [...automationChannels(project), ...shared];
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

/** Takes away the curves of what the channel no longer has. */
export const withoutOrphanedCurves = <
  T extends Pick<AutomationChannel, "id" | "pan" | "inserts" | "plugin" | "automation">,
>(
  channel: T,
): T => ({ ...channel, automation: withoutOrphanedLanes(channel.automation, channel) });

/** The song with a fader or a pan knob somewhere else. The curve of the whole mix moves along with its fader. */
export function withFaderMoved(
  project: Project,
  channelId: string,
  mix: Pick<ChannelMix, "volume" | "pan">,
): Project {
  if (channelId !== MASTER_CHANNEL_ID || mix.volume === undefined) {
    return withChannelMix(project, channelId, mix);
  }
  const volume = Math.min(1, Math.max(0, mix.volume));
  const target = volumeTargetOf({ id: MASTER_CHANNEL_ID });
  return {
    ...project,
    masterVolume: volume,
    masterAutomation: followFader(project.masterAutomation, target, project.masterVolume, volume),
  };
}

/** Leaves out what the channel doesn't have, such as a pan on a group. */
export function withChannelMix(project: Project, channelId: string, mix: ChannelMix): Project {
  const { volume, inserts, sends, automation } = mix;
  if (channelId === MASTER_CHANNEL_ID) {
    const master = masterChannel(project);
    const mixed = withoutOrphanedCurves({
      ...master,
      volume: volume ?? master.volume,
      inserts: inserts ?? master.inserts,
      automation: automation ?? master.automation,
    });
    return {
      ...project,
      masterVolume: mixed.volume,
      masterInserts: mixed.inserts,
      masterAutomation: mixed.automation,
    };
  }
  const set = <T extends { id: string }>(channel: T, changes: Partial<NoInfer<T>>): T =>
    channel.id === channelId ? { ...channel, ...changes } : channel;
  const bus = { ...(volume !== undefined && { volume }), ...(inserts && { inserts }) };
  return {
    ...project,
    tracks: project.tracks.map((track) =>
      track.id === channelId ? withoutOrphanedCurves({ ...track, ...mix }) : track,
    ),
    groups: project.groups.map((group) =>
      group.id === channelId
        ? withoutOrphanedCurves({
            ...group,
            ...bus,
            ...(sends && { sends }),
            ...(automation && { automation }),
          })
        : group,
    ),
    sharedEffects: project.sharedEffects.map((effect) =>
      set(effect, { ...bus, ...(inserts && { inserts: withoutDrySound(inserts) }) }),
    ),
  };
}

/** Selecting a track or a clip closes the channel that was open. */
export function withoutHiddenChannel(selection: Selection): Selection {
  if (selection.trackIds.length === 0 && selection.clipIds.length === 0) return selection;
  const { channelId: _channelId, ...rest } = selection;
  return rest;
}
