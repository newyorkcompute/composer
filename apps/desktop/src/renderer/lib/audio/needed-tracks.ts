import { sidechainTracks, type Project, type Track } from "@composer/song";
import type { TrackInsert } from "@composer/song/track-inserts";
import { plugins } from "./plugins";
import { isTrackAudible } from "./track-audible";

/** What decides which tracks play. */
export type PlayedProject = Pick<Project, "tracks" | "groups" | "sharedEffects" | "masterInserts">;

/** Plugins that aren't there hear nothing. */
const canListen = (insert: TrackInsert) =>
  insert.type !== "plugin" || plugins.find(insert.name, "effect") !== undefined;

/**
 * The tracks to play for what is heard: the audible ones, and those that a device listens to. Also
 * while that device is off, so that it hears them at once when it is turned on as the song plays.
 */
export function neededTracks(project: PlayedProject): readonly Track[] {
  const { tracks, groups, sharedEffects, masterInserts } = project;
  const heard = new Set(tracks.filter((track) => isTrackAudible(track, project)));
  const channels = [...heard, ...groups, ...sharedEffects, { inserts: masterInserts }].map(({ inserts }) => ({
    inserts: inserts.filter(canListen),
  }));
  const sources = new Set(sidechainTracks(tracks, channels));
  return tracks.filter((track) => heard.has(track) || sources.has(track));
}
