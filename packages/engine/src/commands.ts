import { ENGINE_DEVICE_TYPES, ENGINE_PLUGIN_TYPE, ENGINE_RECIPE_TYPE } from "./device-types";
import type {
  EngineAudio,
  EngineBus,
  EngineClick,
  EngineDevice,
  EngineKnob,
  EnginePatch,
  EnginePlay,
  EngineSample,
  EngineScore,
  EngineSend,
  EngineSetting,
} from "./score";

/** The order matches Commands::Type in native/commands.h. */
const COMMANDS = [
  "configure",
  "addAudio",
  "writeAudio",
  "removeAudio",
  "setScore",
  "play",
  "stop",
  "render",
  "addPlugin",
  "openPlugin",
  "addSynth",
  "addSampler",
  "addSample",
  "removeInstrument",
  "noteOn",
  "noteOff",
  "startOffline",
  "listSettings",
  "readSettings",
  "changeSetting",
  "savePlugin",
  "readSpectrum",
  "setOutput",
  "setInput",
] as const;

/** A plugin on this computer. */
export interface EnginePlugin {
  path: string;
  /** Which one in that file, as `composer-engine --list-plugins` says. Default: the first. */
  classId?: string;
  kind: "instrument" | "effect";
}

const HEADER_BYTES = 8;
/** Keeps each message small enough to pass between processes without holding up the window. */
const MAX_SAMPLES_PER_MESSAGE = 1 << 20;
/** The order matches Shape in native/setting.h. */
const SHAPES = ["set", "linear", "exponential"] as const;
/** The order matches Wave in native/waves.h. */
const WAVES = ["sine", "square", "sawtooth", "triangle"] as const;
const NO_GROUP = -1;
const NO_SIDECHAIN = -1;
const NO_INSTRUMENT = 0;
const NO_INPUT_TRACK = -1;

type Field = readonly [type: "u32" | "i32" | "f32" | "f64", value: number];

const u32 = (value: number): Field => ["u32", value];
const i32 = (value: number): Field => ["i32", value];
const f32 = (value: number): Field => ["f32", value];
const f64 = (value: number): Field => ["f64", value];
const flag = (value: boolean): Field => u32(value ? 1 : 0);

/** As in native/device-sound.h. */
function deviceNumber(type: EngineDevice["type"]): number {
  if (type === "plugin") return ENGINE_PLUGIN_TYPE;
  return type === "recipe" ? ENGINE_RECIPE_TYPE : ENGINE_DEVICE_TYPES.indexOf(type);
}

/** A message is its type, the length of the rest, then the values, all little-endian. */
function message(
  command: (typeof COMMANDS)[number],
  fields: readonly Field[],
  rest: Float32Array | Uint8Array = new Uint8Array(0),
): Uint8Array {
  const fieldBytes = fields.reduce((sum, [type]) => sum + (type === "f64" ? 8 : 4), 0);
  const bytes = new Uint8Array(HEADER_BYTES + fieldBytes + rest.byteLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, COMMANDS.indexOf(command), true);
  view.setUint32(4, bytes.length - HEADER_BYTES, true);
  let at = HEADER_BYTES;
  for (const [type, value] of fields) {
    if (type === "u32") view.setUint32(at, value, true);
    else if (type === "i32") view.setInt32(at, value, true);
    else if (type === "f32") view.setFloat32(at, value, true);
    else view.setFloat64(at, value, true);
    at += type === "f64" ? 8 : 4;
  }
  // Every computer Composer runs on is little-endian, so samples are copied as they are.
  bytes.set(new Uint8Array(rest.buffer, rest.byteOffset, rest.byteLength), at);
  return bytes;
}

/** Its length in bytes, then the text. */
function textBytes(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, bytes.length, true);
  return concat(length, bytes);
}

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

/** Writes what the engine is told to do, for an engine that runs at one sample rate. */
export class EngineCommands {
  constructor(private readonly sampleRate: number) {}

  /** Has to come first. */
  configure(): Uint8Array {
    return message("configure", [f64(this.sampleRate)]);
  }

  /**
   * Only for an engine that plays live: play through the device with this name, as Chromium calls
   * it. Null, or a name that no device has, is the one chosen in the computer's own settings.
   */
  setOutput(deviceLabel: string | null): Uint8Array {
    return message("setOutput", [], new TextEncoder().encode(deviceLabel ?? ""));
  }

  /**
   * Only for an engine that plays live: hear the microphone with this name, as Chromium calls it,
   * through the track that the score says. An empty one is that of the computer's own settings. Null
   * closes it.
   */
  setInput(deviceLabel: string | null): Uint8Array {
    const name = new TextEncoder().encode(deviceLabel ?? "");
    return message("setInput", [], Uint8Array.of(deviceLabel === null ? 0 : 1, ...name));
  }

  /** The audio must be at the engine's sample rate, and arrive before a score that uses it. */
  *addAudio(id: number, { sides }: EngineAudio): Generator<Uint8Array> {
    const frames = sides[0]!.length;
    yield message("addAudio", [u32(id), u32(sides.length), u32(frames)]);
    for (const [side, samples] of sides.entries()) {
      for (let offset = 0; offset < frames; offset += MAX_SAMPLES_PER_MESSAGE) {
        const part = samples.subarray(offset, offset + MAX_SAMPLES_PER_MESSAGE);
        yield message("writeAudio", [u32(id), u32(side), u32(offset)], part);
      }
    }
  }

  /** A score that still uses the audio keeps it until the next one. */
  removeAudio(id: number): Uint8Array {
    return message("removeAudio", [u32(id)]);
  }

  /**
   * Loads a VST3 plugin: an instrument for tracks, or an effect for devices that name it. `state` is
   * what the engine last reported for it. If it can't be loaded, the engine says so. Those tracks
   * stay silent, and the sound goes past those devices.
   */
  addPlugin(
    id: number,
    { path, classId = "", kind }: EnginePlugin,
    state: Uint8Array = new Uint8Array(0),
  ): Uint8Array {
    const rest = concat(textBytes(path), textBytes(classId), state);
    return message("addPlugin", [u32(id), flag(kind === "effect")], rest);
  }

  /** Shows the plugin's own window. */
  openPlugin(id: number, title: string): Uint8Array {
    return message("openPlugin", [u32(id)], textBytes(title));
  }

  /** Has the engine report what there is to set in a plugin. */
  listSettings(id: number): Uint8Array {
    return message("listSettings", [u32(id)]);
  }

  /**
   * Has the engine report how a plugin shows these settings at `steps` + 1 values, evenly spread
   * between two that go from 0 to 1. Changes nothing.
   */
  readSettings(
    id: number,
    settingIds: readonly number[],
    { from = 0, to = 1, steps }: { from?: number; to?: number; steps: number },
  ): Uint8Array {
    return message("readSettings", [
      u32(id),
      f64(from),
      f64(to),
      u32(steps),
      u32(settingIds.length),
      ...settingIds.map(u32),
    ]);
  }

  /** The value goes from 0 to 1. It is heard from the next sound on. */
  changeSetting(id: number, settingId: number, value: number): Uint8Array {
    return message("changeSetting", [u32(id), u32(settingId), f64(value)]);
  }

  /** Has the engine report the plugin's state now. Changed settings are in it once it made sound. */
  savePlugin(id: number): Uint8Array {
    return message("savePlugin", [u32(id)]);
  }

  /** Has the next status tell how loud each frequency is in the sound that leaves an EQ. */
  readSpectrum(deviceId: number): Uint8Array {
    return message("readSpectrum", [u32(deviceId)]);
  }

  /** Plugins, synths and samplers share their ids. */
  addSynth(id: number, patch: EnginePatch): Uint8Array {
    const { envelope, filter, vibrato, formants = [] } = patch;
    return message("addSynth", [
      u32(id),
      f32(patch.level),
      f32(envelope.attack),
      f32(envelope.decay),
      f32(envelope.sustain),
      f32(envelope.release),
      flag(filter !== undefined),
      ...(filter ? [filter.cutoff, filter.q, filter.sweep, filter.decay].map(f32) : []),
      f32(vibrato?.rate ?? 0),
      f32(vibrato?.cents ?? 0),
      u32(formants.length),
      ...formants.flatMap(({ frequency, q, level }) => [frequency, q, level].map(f32)),
      u32(patch.oscillators.length),
      ...patch.oscillators.flatMap(({ wave, level, ratio = 1, cents = 0, strike = 0 }) => [
        u32(WAVES.indexOf(wave)),
        ...[level, ratio, cents, strike].map(f32),
      ]),
    ]);
  }

  /** Plays notes with recordings. Notes that it has no sample for stay silent. */
  addSampler(id: number): Uint8Array {
    return message("addSampler", [u32(id)]);
  }

  /** Gives a sampler another recording, also while it plays. It keeps the audio for good. */
  addSample(samplerId: number, sample: EngineSample): Uint8Array {
    return message("addSample", [
      u32(samplerId),
      i32(sample.pitch),
      f32(sample.minVelocity ?? 0),
      f32(sample.maxVelocity ?? Infinity),
      u32(sample.audioId),
      f64(sample.playbackRate),
      f32(sample.level),
      f32(sample.releaseSeconds ?? 0),
      u32(sample.chokeGroup ?? 0),
    ]);
  }

  /** A score that still uses the plugin, synth or sampler keeps it until the next one. */
  removeInstrument(id: number): Uint8Array {
    return message("removeInstrument", [u32(id)]);
  }

  /**
   * Someone plays a key, on the instrument of a track in the score. It sounds at once, whether or
   * not the song plays, until `noteOff` or `stop`. The velocity goes from 0 to 1.
   */
  noteOn(instrumentId: number, pitch: number, velocity: number): Uint8Array {
    return message("noteOn", [u32(instrumentId), i32(pitch), f32(velocity)]);
  }

  noteOff(instrumentId: number, pitch: number): Uint8Array {
    return message("noteOff", [u32(instrumentId), i32(pitch)]);
  }

  /** Playback carries on from the same beat in the new score. */
  setScore(score: EngineScore): Uint8Array {
    const { cycle, groups, effects, tracks, regions, notes } = score;
    return message("setScore", [
      u32(score.revision),
      this.frames(score.secondsPerBeat),
      this.frames(score.endSeconds),
      flag(cycle !== null),
      this.frames(cycle?.startSeconds ?? 0),
      this.frames(cycle?.endSeconds ?? 0),
      ...this.setting(score.masterGain),
      flag(score.isMetronomeOn),
      u32(score.pulseAudioId),
      u32(score.accentAudioId),
      ...this.devices(score.masterDevices),
      this.frames(score.latencySeconds),
      ...this.buses(effects),
      ...this.buses(groups),
      u32(tracks.length),
      ...tracks.flatMap(({ gain, pan, group, instrumentId, instrumentKnobs, devices, holdBackSeconds, sends }) => [
        ...this.setting(gain),
        ...this.setting(pan),
        i32(group ?? NO_GROUP),
        u32(instrumentId ?? NO_INSTRUMENT),
        ...this.knobs(instrumentKnobs),
        ...this.devices(devices),
        this.frames(holdBackSeconds),
        ...this.sends(sends),
      ]),
      i32(score.inputTrack ?? NO_INPUT_TRACK),
      ...this.clicks(score.clicks),
      u32(regions.length),
      ...regions.flatMap((region) => [
        i32(region.track),
        u32(region.audioId),
        this.frames(region.startSeconds),
        this.frames(region.durationSeconds),
        this.frames(region.offsetSeconds),
        flag(region.isReversed),
        f32(region.initialGain),
        u32(region.points.length),
        ...region.points.flatMap(({ atSeconds, gain }) => [this.frames(atSeconds), f32(gain)]),
      ]),
      u32(notes.length),
      ...notes.flatMap((note) => [
        i32(note.track),
        this.frames(note.startSeconds),
        this.frames(note.startSeconds + note.durationSeconds),
        i32(note.pitch),
        f32(note.velocity),
      ]),
    ]);
  }

  play({ id, fromSeconds, countInSeconds, countInClicks }: EnginePlay): Uint8Array {
    return message("play", [
      u32(id),
      this.frames(fromSeconds),
      this.frames(countInSeconds),
      ...this.clicks(countInClicks),
    ]);
  }

  stop(): Uint8Array {
    return message("stop", []);
  }

  /**
   * Only for an engine that runs offline: play the song from its start, so that the next `render`
   * begins with its first beat. From here on the limiter at the end is left out.
   */
  startOffline(): Uint8Array {
    return message("startOffline", []);
  }

  /** Only for an engine that runs offline, which answers with the sound. */
  render(seconds: number): Uint8Array {
    return message("render", [u32(Math.round(seconds * this.sampleRate))]);
  }

  private clicks(clicks: readonly EngineClick[]): Field[] {
    return [
      u32(clicks.length),
      ...clicks.flatMap(({ atSeconds, isAccent }) => [this.frames(atSeconds), flag(isAccent)]),
    ];
  }

  /** The value of its own goes along in full, since rounding it can choose another item of a menu. */
  private knobs(knobs: readonly EngineKnob[] = []): Field[] {
    return [
      u32(knobs.length),
      ...knobs.flatMap(({ id, setting }) => [
        u32(id),
        f64(typeof setting === "number" ? setting : setting.base),
        ...this.setting(setting),
      ]),
    ];
  }

  private setting(setting: EngineSetting): Field[] {
    const { base, points } = typeof setting === "number" ? { base: setting, points: [] } : setting;
    return [
      f32(base),
      u32(points.length),
      ...points.flatMap(({ atSeconds, value, shape }) => [
        this.frames(atSeconds),
        f32(value),
        u32(SHAPES.indexOf(shape)),
      ]),
    ];
  }

  private devices(devices: readonly EngineDevice[]): Field[] {
    return [
      u32(devices.length),
      ...devices.flatMap((device) => [
        u32(device.id),
        i32(deviceNumber(device.type)),
        i32(device.sidechain?.track ?? NO_SIDECHAIN),
        this.frames(device.sidechain?.aheadSeconds ?? 0),
        ...(device.type === "recipe" ? [u32(device.program.length), ...Array.from(device.program, f32)] : []),
        ...(device.type === "plugin"
          ? [u32(device.pluginId), this.frames(device.lateSeconds), ...this.knobs(device.knobs)]
          : [u32(device.settings.length), ...device.settings.flatMap((setting) => this.setting(setting))]),
      ]),
    ];
  }

  private buses(buses: readonly EngineBus[]): Field[] {
    return [
      u32(buses.length),
      ...buses.flatMap(({ gain, devices, holdBackSeconds, sends }) => [
        ...this.setting(gain),
        ...this.devices(devices),
        this.frames(holdBackSeconds),
        ...this.sends(sends),
      ]),
    ];
  }

  private sends(sends: readonly EngineSend[]): Field[] {
    return [
      u32(sends.length),
      ...sends.flatMap(({ effect, gain, holdBackSeconds }) => [
        i32(effect),
        f32(gain),
        this.frames(holdBackSeconds),
      ]),
    ];
  }

  private frames(seconds: number): Field {
    return f64(seconds * this.sampleRate);
  }
}
