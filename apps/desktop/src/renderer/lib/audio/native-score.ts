import {
  EFFECT_TYPES,
  effectLatencyFrames,
  type EffectType,
} from "@composer/effects/effect-voices";
import type { EngineClick, EngineDevice, EngineRegion, EngineScore } from "@composer/engine";
import type { Project } from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import {
  activeInserts,
  TRACK_INSERT_PARAM_SPECS,
  type TrackInsert,
  type TrackInsertOf,
  type TrackInserts,
} from "@composer/song/track-inserts";
import { buildBounceSchedule, type BounceAudioEvent, type BounceSchedule } from "./bounce-schedule";
import { metronomeClicksInWindow } from "./metronome-schedule";
import type { CycleBeatRange } from "./playback-cycle";
import { isTrackAudible } from "./track-audible";

/** At any rate, the same effects play late. */
const SOME_SAMPLE_RATE = 48_000;

/** It has our own effects, but can't make other channels wait for one that plays late. */
const isNativeDevice = (insert: TrackInsert): insert is TrackInsertOf<EffectType> =>
  EFFECT_TYPES.some((type) => type === insert.type) &&
  effectLatencyFrames(insert.type, SOME_SAMPLE_RATE) === 0;

/**
 * Whether the native engine can play all that is heard: so far clips, notes for plugins, volume,
 * pan, groups and some devices.
 */
export function canPlayNatively(project: Project, hasPlugin: (name: string) => boolean): boolean {
  const { channels, groups, sharedEffects, masterInserts, midiEvents } = buildBounceSchedule(project);
  const pluginTrackIds = new Set(
    project.tracks.flatMap((track) =>
      track.kind === "midi" && track.plugin && hasPlugin(track.plugin.name) ? [track.id] : [],
    ),
  );
  return (
    midiEvents.every(({ trackId }) => pluginTrackIds.has(trackId)) &&
    sharedEffects.length === 0 &&
    [...channels, ...groups, { inserts: masterInserts }].every(
      ({ inserts }) => activeInserts(inserts).every(isNativeDevice),
    ) &&
    channels.every(({ automation }) =>
      automation.every(({ enabled, points }) => !enabled || points.length === 0),
    )
  );
}

/** Asked for several times for each version of a song. */
const schedules = new WeakMap<Project, BounceSchedule>();

/** All of the song, also on muted tracks, which can be unmuted at any time. */
function fullSchedule(project: Project): BounceSchedule {
  const known = schedules.get(project);
  if (known) return known;
  const schedule = buildBounceSchedule(project, { ignoreMixAudibility: true });
  schedules.set(project, schedule);
  return schedule;
}

/** Every stretch of audio in the song. */
export function nativeAudioEvents(project: Project): readonly BounceAudioEvent[] {
  return fullSchedule(project).audioEvents;
}

/** The notes of the tracks that play through a plugin. */
function nativeNotes(project: Project, pluginIdOf: (trackId: string) => number | undefined) {
  const trackIndexes = new Map(project.tracks.map(({ id }, index) => [id, index]));
  return fullSchedule(project)
    .midiEvents.filter(({ trackId }) => pluginIdOf(trackId) !== undefined)
    .map(({ trackId, startSeconds, durationSeconds, pitch, velocity }) => ({
      track: trackIndexes.get(trackId)!,
      startSeconds,
      durationSeconds,
      pitch,
      velocity,
    }));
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

/** What the engine calls the plugins and devices of the song. */
export interface NativeIds {
  pluginIdOf: (trackId: string) => number | undefined;
  /** Every device needs one, and keeps it, so that its sound carries over from edit to edit. */
  deviceIdOf: (channelId: string, insertId: string) => number;
}

function nativeDevices(
  channelId: string,
  inserts: TrackInserts,
  { deviceIdOf }: NativeIds,
): EngineDevice[] {
  return activeInserts(inserts)
    .filter(isNativeDevice)
    .map((insert) => {
      const values = insert as unknown as Readonly<Record<string, number>>;
      return {
        id: deviceIdOf(channelId, insert.id),
        type: insert.type,
        settings: TRACK_INSERT_PARAM_SPECS[insert.type].map(({ name }) => values[name]!),
      };
    });
}

/** The mix and the timing of the song. The caller adds the regions whose audio is ready. */
export function nativeSongSettings(
  project: Project,
  endBeat: number,
  cycle: CycleBeatRange | null,
  ids: NativeIds,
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
    masterDevices: nativeDevices(MASTER_CHANNEL_ID, project.masterInserts, ids),
    groups: project.groups.map(({ id, volume, inserts }) => ({
      gain: volume,
      devices: nativeDevices(id, inserts, ids),
    })),
    tracks: project.tracks.map((track) => {
      const group = project.groups.findIndex(({ id }) => id === track.groupId);
      return {
        gain: isTrackAudible(track, project) ? track.volume : 0,
        pan: track.pan,
        group: group === -1 ? null : group,
        pluginId: ids.pluginIdOf(track.id),
        devices: nativeDevices(track.id, track.inserts, ids),
      };
    }),
    notes: nativeNotes(project, ids.pluginIdOf),
    clicks: nativeClicks(project, endBeat),
  };
}
