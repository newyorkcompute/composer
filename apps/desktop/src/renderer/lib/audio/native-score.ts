import type {
  EngineClick,
  EngineDevice,
  EngineKnob,
  EngineNote,
  EngineRegion,
  EngineScore,
  EngineSend,
  EngineSetting,
} from "@composer/engine";
import { lineUpSidechains, masterChannel, type AutomationChannel, type Project, type Sends } from "@composer/song";
import { automationBaseValue, knobAutomationTarget, type TrackAutomationTarget } from "@composer/song/automation-targets";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { lineUpMix, passDevices, type MixTiming } from "@composer/song/mix-timing";
import {
  buildTrackAutomationSchedule,
  getAutomationLane,
  type TrackAutomation,
  type TrackAutomationSchedule,
} from "@composer/song/track-automation";
import { sidechainTrackIdOf, type OwnInsert, type PluginSound, type TrackInsert, type TrackInserts } from "@composer/song/track-inserts";
import { buildBounceSchedule, type BounceAudioEvent, type BounceSchedule } from "./bounce-schedule";
import { sendGain } from "./channel-sends";
import { nativeControlRules } from "./device-controls";
import { buildControlSchedule } from "./insert-automation";
import { metronomeClicksInWindow } from "./metronome-schedule";
import type { CycleBeatRange } from "./playback-cycle";
import type { PluginPlace } from "./plugins";
import { recipeProgram } from "./recipe-programs";
import { sharedEffectSound } from "./mix-bus";
import { isTrackAudible } from "./track-audible";
import { insertLatencyFrames } from "./track-insert-chain";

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

/** The notes of every track. */
function nativeNotes(project: Project): EngineNote[] {
  const trackIndexes = new Map(project.tracks.map(({ id }, index) => [id, index]));
  return fullSchedule(project).midiEvents.map(
    ({ trackId, startSeconds, durationSeconds, pitch, velocity }) => ({
      track: trackIndexes.get(trackId)!,
      startSeconds,
      durationSeconds,
      pitch,
      velocity,
    }),
  );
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

/** The engine at work, and what it calls the instruments and devices of the song. */
export interface NativeContext {
  sampleRate: number;
  instrumentIdOf: (trackId: string) => number | undefined;
  /** A plugin of the song and how many seconds late it sounds, or null if that isn't loaded. */
  pluginAt: (place: PluginPlace) => { id: number; latencySeconds: number } | null;
  /** Every device needs one, and keeps it, so that its sound carries over from edit to edit. */
  deviceIdOf: (channelId: string, insertId: string) => number;
}

/** Numbers devices by their channel and insert. */
export function deviceNumbers(): NativeContext["deviceIdOf"] {
  const ids = new Map<string, number>();
  return (channelId, insertId) => {
    const key = `${channelId}/${insertId}`;
    const id = ids.get(key) ?? ids.size + 1;
    ids.set(key, id);
    return id;
  };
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
  insert: OwnInsert,
  automation: TrackAutomation,
  song: SongLength,
): EngineSetting[] {
  return nativeControlRules(insert).map((rule) =>
    nativeSetting(rule.value(insert), buildControlSchedule(rule, insert, automation, windowOf(song))),
  );
}

export function nativeMixSetting(
  channel: Pick<AutomationChannel, "volume" | "pan" | "inserts" | "automation">,
  target: TrackAutomationTarget,
  song: SongLength,
): EngineSetting {
  return nativeCurve(channel.automation, target, automationBaseValue(channel, target), song);
}

function nativeCurve(
  automation: TrackAutomation,
  target: TrackAutomationTarget,
  baseValue: number,
  song: SongLength,
): EngineSetting {
  const lane = getAutomationLane(automation, target);
  return nativeSetting(baseValue, buildTrackAutomationSchedule({ lane, baseValue, ...windowOf(song) }));
}

/** The chosen knobs of a plugin, also those without a curve, so that one goes back when its curve is taken away. */
function nativeKnobs(
  { knobs = [] }: PluginSound,
  insertId: string | undefined,
  automation: TrackAutomation,
  song: SongLength,
): EngineKnob[] {
  return knobs.map(({ id, value }) => ({
    id,
    setting: nativeCurve(automation, knobAutomationTarget(id, insertId), value, song),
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
  const { sampleRate, deviceIdOf, pluginAt } = context;
  const song = { endBeat, secondsPerBeat };
  const insertLatency = (channelId: string, insert: TrackInsert) =>
    insert.type === "plugin"
      ? (pluginAt({ channelId, insertId: insert.id })?.latencySeconds ?? 0)
      : insertLatencyFrames([insert], sampleRate) / sampleRate;
  const { sourceOf } = lineUpSidechains(project.tracks);
  const instrumentLatency = (channelId: string) => pluginAt({ channelId })?.latencySeconds ?? 0;
  const passChannel = (
    inserts: TrackInserts,
    channelId: string,
    { arrivalAt, departureFrom }: Pick<MixTiming, "arrivalAt" | "departureFrom">,
  ) =>
    passDevices({
      inserts,
      arrivesAt: arrivalAt(channelId) + instrumentLatency(channelId),
      latencyOf: (insert) => insertLatency(channelId, insert),
      // A plugin that isn't loaded listens to nothing.
      sourceOf: (insert) =>
        insert.type === "plugin" && !pluginAt({ channelId, insertId: insert.id }) ? null : sourceOf(insert),
      departureFrom,
    });
  const timing = lineUpMix(
    project,
    (inserts, channelId, soFar) =>
      passChannel(inserts, channelId, soFar).departsAt - soFar.arrivalAt(channelId),
  );
  const devicesOf = (channelId: string, inserts: TrackInserts, automation: TrackAutomation) =>
    passChannel(inserts, channelId, timing).stops.flatMap((stop): EngineDevice[] => {
      const { insert } = stop;
      const id = deviceIdOf(channelId, insert.id);
      const sidechain = stop.sidechain && {
        track: project.tracks.indexOf(stop.sidechain.source),
        aheadSeconds: stop.sidechain.ahead,
      };
      if (insert.type === "recipe") {
        const settings = nativeSettings(insert, automation, song);
        return [{ id, type: "recipe", program: recipeProgram(insert.recipe), settings }];
      }
      if (insert.type !== "plugin") {
        const type = sidechainTrackIdOf(insert) === undefined ? insert.type : "ducker";
        return [{ id, type, settings: nativeSettings(insert, automation, song), sidechain }];
      }
      const plugin = pluginAt({ channelId, insertId: insert.id });
      const knobs = nativeKnobs(insert, insert.id, automation, song);
      return plugin
        ? [{ id, type: "plugin", pluginId: plugin.id, knobs, lateSeconds: stop.arrivesAt, sidechain }]
        : [];
    });
  return {
    secondsPerBeat,
    endSeconds: endBeat * secondsPerBeat,
    cycle: cycle && {
      startSeconds: cycle.startBeat * secondsPerBeat,
      endSeconds: cycle.endBeat * secondsPerBeat,
    },
    masterGain: nativeMixSetting(masterChannel(project), "master.volume", song),
    masterDevices: devicesOf(MASTER_CHANNEL_ID, project.masterInserts, project.masterAutomation),
    latencySeconds: timing.latency,
    effects: project.sharedEffects.map(sharedEffectSound).map(({ id, volume, inserts }) => ({
      gain: volume,
      devices: devicesOf(id, inserts, []),
      holdBackSeconds: timing.waitBetween(id, MASTER_CHANNEL_ID),
      sends: [],
    })),
    groups: project.groups.map((group) => ({
      gain: nativeMixSetting(group, "track.volume", song),
      devices: devicesOf(group.id, group.inserts, group.automation),
      holdBackSeconds: timing.waitBetween(group.id, MASTER_CHANNEL_ID),
      sends: nativeSends(group.id, group.sends, project, timing),
    })),
    tracks: project.tracks.map((track) => {
      const group = project.groups.findIndex(({ id }) => id === track.groupId);
      // A built-in instrument that stands in for the plugin has other knobs.
      const plugin = track.kind === "midi" && pluginAt({ channelId: track.id }) ? track.plugin : undefined;
      return {
        gain: isTrackAudible(track, project) ? nativeMixSetting(track, "track.volume", song) : 0,
        pan: nativeMixSetting(track, "track.pan", song),
        group: group === -1 ? null : group,
        instrumentId: context.instrumentIdOf(track.id),
        instrumentKnobs: plugin && nativeKnobs(plugin, undefined, track.automation, song),
        devices: devicesOf(track.id, track.inserts, track.automation),
        holdBackSeconds: timing.waitBetween(
          track.id,
          project.groups[group]?.id ?? MASTER_CHANNEL_ID,
        ),
        sends: nativeSends(track.id, track.sends, project, timing),
      };
    }),
    notes: nativeNotes(project),
    clicks: nativeClicks(project, endBeat),
  };
}
