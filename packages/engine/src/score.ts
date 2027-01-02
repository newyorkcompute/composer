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

/** A knob of a plugin that the song moves. The others stay as the plugin has them. */
export interface EngineKnob {
  /** As in what `listSettings` reports. */
  id: number;
  /** From 0 to 1. */
  setting: EngineSetting;
}

/**
 * A track that a device listens to besides, such as a kick drum that makes it duck. It hears that
 * track after its devices but before its volume, so also while it is muted. Tracks can't listen to
 * each other in a circle.
 */
export interface EngineSidechain {
  /** Index into the score's tracks. */
  track: number;
  /**
   * How much earlier that track comes out of its devices than the sound reaches the device. Below
   * zero the sound waits for it. The `lateSeconds` of a plugin has that wait in it.
   */
  aheadSeconds: number;
}

/** An effect of someone else's. */
export interface EnginePluginDevice {
  id: number;
  type: "plugin";
  /** As in `addPlugin`. If it could not be loaded, the sound goes past it. */
  pluginId: number;
  /** How late the sound reaches it, so that it knows which beat it hears. */
  lateSeconds: number;
  /** At most 64. */
  knobs?: readonly EngineKnob[];
  sidechain?: EngineSidechain;
}

/** One of Composer's own devices. */
export interface EngineOwnDevice {
  /** Stays the same from one score to the next, so that its sound carries over. */
  id: number;
  type: EngineDeviceType;
  /**
   * In the order of its knobs. A filter has the frequency and the resonance, as the Q in dB, of
   * its low cut and then of its high cut. The time of a delay, and the length and the pre-delay of
   * a reverb, can't move.
   */
  settings: readonly EngineSetting[];
  /** Only a ducker listens. Without one, it leaves the sound as it is. */
  sidechain?: EngineSidechain;
}

/** An effect that someone described in words. */
export interface EngineRecipeDevice {
  /** As in `EngineOwnDevice`. */
  id: number;
  type: "recipe";
  /** From `compileRecipe` in `@composer/song`. */
  program: Float32Array;
  /** Where its knobs are. */
  settings: readonly EngineSetting[];
  sidechain?: undefined;
}

export type EngineDevice = EngineOwnDevice | EngineRecipeDevice | EnginePluginDevice;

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
  gain: EngineSetting;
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
  /** What plays its notes, if anything: a plugin, a synth or a sampler. */
  instrumentId?: number;
  /** Of the instrument, if that is a plugin. At most 64. */
  instrumentKnobs?: readonly EngineKnob[];
  /** The sound goes through them in this order, before the gain and the pan. */
  devices: readonly EngineDevice[];
  /** Some devices look ahead, so they play late. Other channels wait this long to stay in time. */
  holdBackSeconds: number;
  sends: readonly EngineSend[];
}

/** The sound of a synth. Times are in seconds, and playing softer darkens it. */
export interface EnginePatch {
  level: number;
  /** At most eight. */
  oscillators: readonly {
    wave: "sine" | "square" | "sawtooth" | "triangle";
    level: number;
    /** Multiple of the note's frequency. Default 1. */
    ratio?: number;
    cents?: number;
    /** Fades out over this many seconds, and stands out more the harder the note is hit. */
    strike?: number;
  }[];
  envelope: { attack: number; decay: number; sustain: number; release: number };
  /** Lowpass that opens by `sweep` octaves at the start of each note, then settles. */
  filter?: { cutoff: number; q: number; sweep: number; decay: number };
  /** Vowel resonances the oscillators pass through. At most four. */
  formants?: readonly { frequency: number; q: number; level: number }[];
  vibrato?: { rate: number; cents: number };
}

/** A recording that a sampler plays for the notes of one pitch. */
/** Several for the same notes take turns, in the order in which they were added. */
export interface EngineSample {
  /** At any sample rate. */
  audioId: number;
  pitch: number;
  /** Only for notes hit this hard, up to but not including `maxVelocity`. All of them by default. */
  minVelocity?: number;
  maxVelocity?: number;
  /** Seconds of the recording that go by in a second, if it had the engine's sample rate. */
  playbackRate: number;
  /** On top of the velocity. */
  level: number;
  /** The time constant with which it fades once the note ends. Without it, it rings on. */
  releaseSeconds?: number;
  /** From 1. A note cuts off those that still sound of the same group, as a closing hi-hat does. */
  chokeGroup?: number;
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
  masterGain: EngineSetting;
  /** For the whole mix, before its gain. */
  masterDevices: readonly EngineDevice[];
  /** How late the whole mix comes out, because of devices that look ahead. */
  latencySeconds: number;
  groups: readonly EngineBus[];
  /** Tracks and groups send sound to them. */
  effects: readonly EngineBus[];
  tracks: readonly EngineTrack[];
  /** The track that a microphone is heard through, if there is one. Without, it goes into the mix. */
  inputTrack?: number | undefined;
  regions: readonly EngineRegion[];
  /** Only tracks with an instrument play notes. */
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
