import {
  findDeviceChannel,
  withoutHiddenChannel,
  type DeviceChannel,
  type Project,
  type Track,
} from "@composer/song";

/** What the bottom panel shows for its track: the clip editor or the track's devices. Or the mixer, for all of them. */
export type DetailView = "clip" | "devices" | "mixer";

/** How a drum clip is edited: on the step sequencer or in the piano roll. */
export type DrumView = "steps" | "notes";

/** The track the bottom panel is about: the selected clip's, or else the selected one. */
export function resolveDetailTrack(project: Project): Track | null {
  const { clipIds, trackIds } = project.selection;
  const clipTrack = project.tracks.find((track) =>
    track.clips.some((clip) => clip.id === clipIds.at(-1)),
  );
  return clipTrack ?? project.tracks.find((track) => track.id === trackIds.at(-1)) ?? null;
}

/** The whole mix, when the bottom panel is about it. A selected track or clip comes first. */
export function resolveMixChannel(project: Project): DeviceChannel | null {
  const { channelId } = withoutHiddenChannel(project.selection);
  return channelId === undefined ? null : findDeviceChannel(project, channelId);
}
