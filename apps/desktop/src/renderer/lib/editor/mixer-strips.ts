import {
  groupChannel,
  masterChannel,
  type DeviceChannel,
  type Project,
  type SharedEffect,
  type Track,
  type TrackGroup,
} from "@composer/song";
import { isGroupAudible, isTrackAudible } from "@/lib/audio/track-audible";
import { arrangementRows } from "./arrangement-rows";
import { resolveTrackAccentColor, resolveTrackHeaderAccentColor } from "./track-accent-color";

/** One channel of the mixer. */
export type MixerStrip = {
  channel: DeviceChannel;
  /** Null for shared effects and the whole mix. */
  color: string | null;
  /** The line that joins a group and its tracks. */
  groupColor?: string;
  isAudible: boolean;
} & (
  | { kind: "track"; track: Track }
  | { kind: "group"; group: TrackGroup }
  | { kind: "effect"; effect: SharedEffect }
  | { kind: "master" }
);

/** The mixer from left to right, in the order of the track list. The whole mix comes last. */
export function mixerStrips(project: Project): MixerStrip[] {
  const rows = arrangementRows(project).map((row): MixerStrip => {
    if (row.kind === "track") {
      const { track, group } = row;
      return {
        kind: "track",
        track,
        channel: track,
        color: resolveTrackHeaderAccentColor(track),
        groupColor: group && resolveTrackAccentColor(group),
        isAudible: isTrackAudible(track, project),
      };
    }
    if (row.kind === "group") {
      const color = resolveTrackAccentColor(row.group);
      return {
        kind: "group",
        group: row.group,
        channel: groupChannel(row.group),
        color,
        groupColor: color,
        isAudible: isGroupAudible(row.group, project),
      };
    }
    return {
      kind: "effect",
      effect: row.effect,
      channel: { ...row.effect, locked: false },
      color: null,
      isAudible: !row.effect.mute,
    };
  });
  return [
    ...rows,
    { kind: "master", channel: masterChannel(project), color: null, isAudible: true },
  ];
}

/** The tracks and groups that are soloed. */
export function soloedChannelIds({ tracks, groups }: Pick<Project, "tracks" | "groups">): string[] {
  return [...tracks, ...groups].filter(({ solo }) => solo).map(({ id }) => id);
}
