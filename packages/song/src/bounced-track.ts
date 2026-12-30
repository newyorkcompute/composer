import { isMixTarget } from "./automation-targets";
import { extendProjectPatches } from "./clip-edit";
import {
  applyPatches,
  createEmptyAudioTrack,
  duplicateTrack,
  findTrack,
  insertTrackAfter,
  normalizeTrackName,
} from "./helpers";
import type { AudioClip, AudioTrack, Project, Track, TrackId } from "./types";

/** The track with only the automation that is part of its sound, which is that of its devices and its instrument. */
export function withoutMixAutomation(track: Track): Track {
  return {
    ...track,
    automation: track.automation.filter(({ target }) => !isMixTarget(target)),
  };
}

/** A track for the recorded sound of another one. Its mix still applies, but its devices are in the sound. */
function createBouncedTrack(source: Track, clip: Omit<AudioClip, "trackId">): AudioTrack {
  const { volume, pan, sends, automation } = duplicateTrack(source, { includeContent: false });
  const track = createEmptyAudioTrack(normalizeTrackName(`${source.name} audio`)!);
  return {
    ...track,
    volume,
    pan,
    sends,
    inserts: [],
    automation: automation.filter(({ target }) => isMixTarget(target)),
    solo: source.solo,
    colorSlot: source.colorSlot,
    clips: [{ ...clip, trackId: track.id }],
  };
}

/**
 * Adds a track's sound as audio right below it, and mutes the track instead of removing it, so its
 * notes and devices can still be changed. The project grows if the sound rings on past its end.
 */
export function withBouncedTrack(
  project: Project,
  sourceTrackId: TrackId,
  clip: Omit<AudioClip, "trackId">,
): Project {
  const source = findTrack(project, sourceTrackId);
  if (!source) return project;
  const bounced = createBouncedTrack(source, clip);
  const tracks = project.tracks.map((track) =>
    track.id === sourceTrackId ? { ...track, mute: true, solo: false } : track,
  );
  return applyPatches(
    {
      ...project,
      tracks: insertTrackAfter(tracks, bounced, sourceTrackId),
      selection: {
        ...project.selection,
        trackIds: [bounced.id],
        clipIds: [clip.id],
        noteIds: [],
        channelId: undefined,
      },
    },
    extendProjectPatches(project, clip.startBeat + clip.durationBeats),
  );
}
