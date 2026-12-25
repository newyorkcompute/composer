import type { EngineClick, EngineRegion, EngineScore } from "@composer/engine";
import type { Project } from "@composer/song";
import { activeInserts } from "@composer/song/track-inserts";
import { buildBounceSchedule, type BounceAudioEvent } from "./bounce-schedule";
import { metronomeClicksInWindow } from "./metronome-schedule";
import type { CycleBeatRange } from "./playback-cycle";
import { isTrackAudible } from "./track-audible";

/** Whether the native engine can play all that is heard: so far clips, volume, pan and groups. */
export function canPlayNatively(project: Project): boolean {
  const { channels, groups, sharedEffects, masterInserts, midiEvents } = buildBounceSchedule(project);
  return (
    midiEvents.length === 0 &&
    sharedEffects.length === 0 &&
    [...channels, ...groups, { inserts: masterInserts }].every(
      ({ inserts }) => activeInserts(inserts).length === 0,
    ) &&
    channels.every(({ automation }) =>
      automation.every(({ enabled, points }) => !enabled || points.length === 0),
    )
  );
}

/** Asked for several times for each version of a song. */
const eventsByProject = new WeakMap<Project, readonly BounceAudioEvent[]>();

/** Every stretch of audio in the song, also on muted tracks, which can be unmuted at any time. */
export function nativeAudioEvents(project: Project): readonly BounceAudioEvent[] {
  const known = eventsByProject.get(project);
  if (known) return known;
  const { audioEvents } = buildBounceSchedule(project, { ignoreMixAudibility: true });
  eventsByProject.set(project, audioEvents);
  return audioEvents;
}

/** The same start, cuts and fades that `startPlaybackSource` is given, but for a whole region. */
export function nativeRegion(
  event: BounceAudioEvent,
  audioId: number,
): Omit<EngineRegion, "track"> {
  return {
    audioId,
    startSeconds: event.startSeconds,
    durationSeconds: event.outputDurationSeconds,
    // The audio is already stretched, so positions in it are too.
    offsetSeconds: event.sourceOffsetSeconds / event.playbackRate,
    isReversed: event.isReversed,
    initialGain: event.initialGain,
    points: event.points
      .filter(({ timeSeconds }) => timeSeconds > 0)
      .map(({ timeSeconds, gain }) => ({ atSeconds: timeSeconds, gain })),
  };
}

export function nativeClicks(
  { timeSignature, tempo }: Pick<Project, "timeSignature" | "tempo">,
  beats: number,
): EngineClick[] {
  return metronomeClicksInWindow({
    transportOriginBeat: 0,
    fromBeat: 0,
    untilBeat: beats,
    timeSignature,
    secondsPerBeat: 60 / tempo,
  }).map(({ transportTimeSeconds, accent }) => ({
    atSeconds: transportTimeSeconds,
    isAccent: accent,
  }));
}

/** The mix and the timing of the song. The caller adds the regions whose audio is ready. */
export function nativeSongSettings(
  project: Project,
  endBeat: number,
  cycle: CycleBeatRange | null,
): Omit<EngineScore, "revision" | "regions" | "isMetronomeOn" | "pulseAudioId" | "accentAudioId"> {
  const secondsPerBeat = 60 / project.tempo;
  return {
    secondsPerBeat,
    endSeconds: endBeat * secondsPerBeat,
    cycle: cycle && {
      startSeconds: cycle.startBeat * secondsPerBeat,
      endSeconds: cycle.endBeat * secondsPerBeat,
    },
    masterGain: project.masterVolume,
    groupGains: project.groups.map(({ volume }) => volume),
    tracks: project.tracks.map((track) => {
      const group = project.groups.findIndex(({ id }) => id === track.groupId);
      return {
        gain: isTrackAudible(track, project) ? track.volume : 0,
        pan: track.pan,
        group: group === -1 ? null : group,
      };
    }),
    notes: [],
    clicks: nativeClicks(project, endBeat),
  };
}
