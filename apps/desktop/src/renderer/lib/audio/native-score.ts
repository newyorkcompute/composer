import type {
  EngineClick,
  EngineDevice,
  EngineRegion,
  EngineScore,
  EngineSend,
  EngineSetting,
} from "@composer/engine";
import type { Project, Sends, Track } from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { lineUpMix, type MixTiming } from "@composer/song/mix-timing";
import {
  buildTrackAutomationSchedule,
  getAutomationLane,
  type TrackAutomation,
  type TrackAutomationSchedule,
} from "@composer/song/track-automation";
import { activeInserts, type TrackInsert, type TrackInserts } from "@composer/song/track-inserts";
import { buildBounceSchedule, type BounceAudioEvent, type BounceSchedule } from "./bounce-schedule";
import { sendGain } from "./channel-sends";
import { nativeControlRules } from "./device-controls";
import { buildControlSchedule } from "./insert-automation";
import { metronomeClicksInWindow } from "./metronome-schedule";
import type { CycleBeatRange } from "./playback-cycle";
import { sharedEffectSound } from "./mix-bus";
import { isTrackAudible } from "./track-audible";
import { insertLatencyFrames } from "./track-insert-chain";

/**
 * Whether the native engine can play all that is heard, which is all but the notes of the built-in
 * instruments.
 */
export function canPlayNatively(project: Project, hasPlugin: (name: string) => boolean): boolean {
  const { midiEvents } = buildBounceSchedule(project);
  const pluginTrackIds = new Set(
    project.tracks.flatMap((track) =>
      track.kind === "midi" && track.plugin && hasPlugin(track.plugin.name) ? [track.id] : [],
    ),
  );
  return midiEvents.every(({ trackId }) => pluginTrackIds.has(trackId));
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

/** The engine at work, and what it calls the plugins and devices of the song. */
export interface NativeContext {
  sampleRate: number;
  pluginIdOf: (trackId: string) => number | undefined;
  /** Every device needs one, and keeps it, so that its sound carries over from edit to edit. */
  deviceIdOf: (channelId: string, insertId: string) => number;
}

/** The whole song, which every curve is worked out for. */
interface SongLength {
  endBeat: number;
  secondsPerBeat: number;
}

const windowOf = ({ endBeat, secondsPerBeat }: SongLength) => ({
  windowStartBeat: 0,
  windowEndBeat: endBeat,
  secondsPerBeat,
});

function nativeSetting(base: number, schedule: TrackAutomationSchedule | null): EngineSetting {
  if (!schedule || (schedule.points.length === 0 && schedule.initial.value === base)) return base;
  const { initial, points } = schedule;
  return {
    base,
    points: [{ ...initial, method: "set" as const }, ...points].map(
      ({ timeSeconds, value, method }) => ({ atSeconds: timeSeconds, value, shape: method }),
    ),
  };
}

/** In the order in which the engine reads them. */
export function nativeSettings(
  insert: TrackInsert,
  automation: TrackAutomation,
  song: SongLength,
): EngineSetting[] {
  return nativeControlRules(insert.type).map((rule) =>
    nativeSetting(rule.value(insert), buildControlSchedule(rule, insert, automation, windowOf(song))),
  );
}

export function nativeMixSetting(
  track: Pick<Track, "volume" | "pan" | "automation">,
  name: "volume" | "pan",
  song: SongLength,
): EngineSetting {
  const baseValue = track[name];
  const lane = getAutomationLane(track.automation, `track.${name}`);
  return nativeSetting(
    baseValue,
    buildTrackAutomationSchedule({ lane, baseValue, ...windowOf(song) }),
  );
}

function nativeSends(
  channelId: string,
  sends: Sends = {},
  { sharedEffects }: Project,
  timing: MixTiming,
): EngineSend[] {
  return sharedEffects.flatMap(({ id }, effect) => {
    const amount = sends[id];
    if (!amount) return [];
    return [{ effect, gain: sendGain(amount), holdBackSeconds: timing.waitBetween(channelId, id) }];
  });
}

/** The mix and the timing of the song. The caller adds the regions whose audio is ready. */
export function nativeSongSettings(
  project: Project,
  endBeat: number,
  cycle: CycleBeatRange | null,
  context: NativeContext,
): Omit<EngineScore, "revision" | "regions" | "isMetronomeOn" | "pulseAudioId" | "accentAudioId"> {
  const secondsPerBeat = 60 / project.tempo;
  const { sampleRate, deviceIdOf } = context;
  const song = { endBeat, secondsPerBeat };
  /** Only tracks have curves. */
  const devicesOf = (channelId: string, inserts: TrackInserts, automation: TrackAutomation = []) =>
    activeInserts(inserts).map((insert): EngineDevice => ({
      id: deviceIdOf(channelId, insert.id),
      type: insert.type,
      settings: nativeSettings(insert, automation, song),
    }));
  const timing = lineUpMix(
    project,
    (inserts) => insertLatencyFrames(inserts, sampleRate) / sampleRate,
  );
  return {
    secondsPerBeat,
    endSeconds: endBeat * secondsPerBeat,
    cycle: cycle && {
      startSeconds: cycle.startBeat * secondsPerBeat,
      endSeconds: cycle.endBeat * secondsPerBeat,
    },
    masterGain: project.masterVolume,
    masterDevices: devicesOf(MASTER_CHANNEL_ID, project.masterInserts),
    latencySeconds: timing.latency,
    effects: project.sharedEffects.map(sharedEffectSound).map(({ id, volume, inserts }) => ({
      gain: volume,
      devices: devicesOf(id, inserts),
      holdBackSeconds: timing.waitBetween(id, MASTER_CHANNEL_ID),
      sends: [],
    })),
    groups: project.groups.map(({ id, volume, inserts, sends }) => ({
      gain: volume,
      devices: devicesOf(id, inserts),
      holdBackSeconds: timing.waitBetween(id, MASTER_CHANNEL_ID),
      sends: nativeSends(id, sends, project, timing),
    })),
    tracks: project.tracks.map((track) => {
      const group = project.groups.findIndex(({ id }) => id === track.groupId);
      return {
        gain: isTrackAudible(track, project) ? nativeMixSetting(track, "volume", song) : 0,
        pan: nativeMixSetting(track, "pan", song),
        group: group === -1 ? null : group,
        pluginId: context.pluginIdOf(track.id),
        devices: devicesOf(track.id, track.inserts, track.automation),
        holdBackSeconds: timing.waitBetween(
          track.id,
          project.groups[group]?.id ?? MASTER_CHANNEL_ID,
        ),
        sends: nativeSends(track.id, track.sends, project, timing),
      };
    }),
    notes: nativeNotes(project, context.pluginIdOf),
    clicks: nativeClicks(project, endBeat),
  };
}
