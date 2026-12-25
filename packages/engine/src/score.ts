import type { EngineDeviceType } from "./device-types";

/** One or two channels of equal length. */
export interface EngineAudio {
  readonly sides: readonly Float32Array[];
}

/** Straight lines from `initialGain` through each point. */
export interface EngineEnvelope {
  initialGain: number;
  points: readonly { atSeconds: number; gain: number }[];
}

/** A stretch of audio on a track. */
export interface EngineRegion extends EngineEnvelope {
  /** Index into the score's tracks. */
  track: number;
  audioId: number;
  startSeconds: number;
  durationSeconds: number;
  /** Where in the audio it starts. */
  offsetSeconds: number;
  isReversed: boolean;
}

/** A setting that moves while the song plays. */
export interface EngineCurve {
  /** Where the setting is while stopped, and before the first point. */
  base: number;
  /**
   * In order. The shape says how the setting gets from the point before to this one. An exponential
   * one needs both to be above zero.
   */
  points: readonly { atSeconds: number; value: number; shape: "set" | "linear" | "exponential" }[];
}

export type EngineSetting = number | EngineCurve;

/** One of Composer's own devices. */
export interface EngineDevice {
  /** Stays the same from one score to the next, so that its sound carries over. */
  id: number;
  type: EngineDeviceType;
  /**
   * In the order of its knobs. A filter has the frequency and the resonance, as the Q in dB, of
   * its low cut and then of its high cut. The time of a delay, and the length and the pre-delay of
   * a reverb, can't move.
   */
  settings: readonly EngineSetting[];
}

/** What a track or a group plays into a shared effect, on top of its own sound. */
export interface EngineSend {
  /** Index into the score's effects. */
  effect: number;
  /** On top of the gain of the channel. */
  gain: number;
  /** As on a track, to be in time with the others that play into the effect. */
  holdBackSeconds: number;
}

/** Where several channels come together: a group, or a shared effect. */
export interface EngineBus {
  /** Zero when muted. */
  gain: number;
  devices: readonly EngineDevice[];
  /** As on a track. */
  holdBackSeconds: number;
  /** Only from a group. */
  sends: readonly EngineSend[];
}

export interface EngineTrack {
  /** Zero when muted. */
  gain: EngineSetting;
  /** From -1, left, to 1, right. */
  pan: EngineSetting;
  /** Index into the score's groups, or null when it plays into the whole mix. */
  group: number | null;
  /** The plugin that plays its notes, if any. */
  pluginId?: number;
  /** The sound goes through them in this order, before the gain and the pan. */
  devices: readonly EngineDevice[];
  /** Some devices look ahead, so they play late. Other channels wait this long to stay in time. */
  holdBackSeconds: number;
  sends: readonly EngineSend[];
}

export interface EngineNote {
  /** Index into the score's tracks. */
  track: number;
  startSeconds: number;
  durationSeconds: number;
  /** A MIDI note number. */
  pitch: number;
  /** From 0 to 1. */
  velocity: number;
}

export interface EngineClick {
  atSeconds: number;
  isAccent: boolean;
}

/** All the engine needs to play one version of a song. */
export interface EngineScore {
  /** Comes back with the levels, to say which tracks they are for. */
  revision: number;
  secondsPerBeat: number;
  endSeconds: number;
  cycle: { startSeconds: number; endSeconds: number } | null;
  masterGain: number;
  /** For the whole mix, before its gain. */
  masterDevices: readonly EngineDevice[];
  /** How late the whole mix comes out, because of devices that look ahead. */
  latencySeconds: number;
  groups: readonly EngineBus[];
  /** Tracks and groups send sound to them. */
  effects: readonly EngineBus[];
  tracks: readonly EngineTrack[];
  regions: readonly EngineRegion[];
  /** Only tracks with a plugin play notes. */
  notes: readonly EngineNote[];
  isMetronomeOn: boolean;
  clicks: readonly EngineClick[];
  pulseAudioId: number;
  accentAudioId: number;
}

export interface EnginePlay {
  /** Comes back with the position, to tell one playback from the next. */
  id: number;
  fromSeconds: number;
  countInSeconds: number;
  /** Seconds after the count-in starts. */
  countInClicks: readonly EngineClick[];
}
