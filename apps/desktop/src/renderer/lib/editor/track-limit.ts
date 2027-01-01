import type { Project } from "@composer/song";
import { MAX_PROJECT_TRACKS } from "@composer/song/project-file";

/** A song with more tracks could not be saved. */
export const TRACK_LIMIT_MESSAGE = `A song can have up to ${MAX_PROJECT_TRACKS} tracks.`;

export function hasRoomForTrack({ tracks }: Project): boolean {
  return tracks.length < MAX_PROJECT_TRACKS;
}
