import type { EngineClick, EngineDevice, EngineRegion, EngineScore, EngineSend } from "@composer/engine";
import type { Project, Sends } from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { lineUpMix, type MixTiming } from "@composer/song/mix-timing";
import {
  activeInserts,
  TRACK_INSERT_PARAM_SPECS,
  type TrackInsert,
  type TrackInserts,
} from "@composer/song/track-inserts";
import { buildBounceSchedule, type BounceAudioEvent, type BounceSchedule } from "./bounce-schedule";
import { sendGain } from "./channel-sends";
import { cutQ, HIGH_CUT_OPEN_HZ, LOW_CUT_OPEN_HZ } from "./filter-cuts";
import { metronomeClicksInWindow } from "./metronome-schedule";
import type { CycleBeatRange } from "./playback-cycle";
import { sharedEffectSound } from "./mix-bus";
import { isTrackAudible } from "./track-audible";
import { insertLatencyFrames } from "./track-insert-chain";

/**
 * Whether the native engine can play all that is heard: so far clips, notes for plugins, volume,
 * pan, groups, shared effects and devices.
 */
export function canPlayNatively(project: Project, hasPlugin: (name: string) => boolean): boolean {
  const { channels, midiEvents } = buildBounceSchedule(project);
  const pluginTrackIds = new Set(
    project.tracks.flatMap((track) =>
      track.kind === "midi" && track.plugin && hasPlugin(track.plugin.name) ? [track.id] : [],
    ),
  );
  return (
    midiEvents.every(({ trackId }) => pluginTrackIds.has(trackId)) &&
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

/** The engine at work, and what it calls the plugins and devices of the song. */
export interface NativeContext {
  sampleRate: number;
  pluginIdOf: (trackId: string) => number | undefined;
  /** Every device needs one, and keeps it, so that its sound carries over from edit to edit. */
  deviceIdOf: (channelId: string, insertId: string) => number;
}

/** In the order in which the engine reads them. */
export function nativeSettings(insert: TrackInsert): number[] {
  if (insert.type === "filter") {
    const { lowCutHz, highCutHz, resonanceDb } = insert;
    return [
      lowCutHz,
      cutQ(lowCutHz, LOW_CUT_OPEN_HZ, resonanceDb),
      highCutHz,
      cutQ(highCutHz, HIGH_CUT_OPEN_HZ, resonanceDb),
    ];
  }
  const values = insert as unknown as Readonly<Record<string, number>>;
  return TRACK_INSERT_PARAM_SPECS[insert.type].map(({ name }) => values[name]!);
}

function nativeDevices(
  channelId: string,
  inserts: TrackInserts,
  { deviceIdOf }: NativeContext,
): EngineDevice[] {
  return activeInserts(inserts).map((insert) => ({
    id: deviceIdOf(channelId, insert.id),
    type: insert.type,
    settings: nativeSettings(insert),
  }));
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
  const { sampleRate } = context;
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
    masterDevices: nativeDevices(MASTER_CHANNEL_ID, project.masterInserts, context),
    latencySeconds: timing.latency,
    effects: project.sharedEffects.map(sharedEffectSound).map(({ id, volume, inserts }) => ({
      gain: volume,
      devices: nativeDevices(id, inserts, context),
      holdBackSeconds: timing.waitBetween(id, MASTER_CHANNEL_ID),
      sends: [],
    })),
    groups: project.groups.map(({ id, volume, inserts, sends }) => ({
      gain: volume,
      devices: nativeDevices(id, inserts, context),
      holdBackSeconds: timing.waitBetween(id, MASTER_CHANNEL_ID),
      sends: nativeSends(id, sends, project, timing),
    })),
    tracks: project.tracks.map((track) => {
      const group = project.groups.findIndex(({ id }) => id === track.groupId);
      return {
        gain: isTrackAudible(track, project) ? track.volume : 0,
        pan: track.pan,
        group: group === -1 ? null : group,
        pluginId: context.pluginIdOf(track.id),
        devices: nativeDevices(track.id, track.inserts, context),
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
