import type { EngineAudio, EngineClick, EnginePlay, EngineScore } from "./score";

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
] as const;

const HEADER_BYTES = 8;
/** Keeps each message small enough to pass between processes without holding up the window. */
const MAX_SAMPLES_PER_MESSAGE = 1 << 20;
const NO_GROUP = -1;

type Field = readonly [type: "u32" | "i32" | "f32" | "f64", value: number];

const u32 = (value: number): Field => ["u32", value];
const i32 = (value: number): Field => ["i32", value];
const f32 = (value: number): Field => ["f32", value];
const f64 = (value: number): Field => ["f64", value];
const flag = (value: boolean): Field => u32(value ? 1 : 0);

/** A message is its type, the length of the rest, then the values, all little-endian. */
function message(
  command: (typeof COMMANDS)[number],
  fields: readonly Field[],
  samples: Float32Array = new Float32Array(0),
): Uint8Array {
  const fieldBytes = fields.reduce((sum, [type]) => sum + (type === "f64" ? 8 : 4), 0);
  const bytes = new Uint8Array(HEADER_BYTES + fieldBytes + samples.byteLength);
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
  bytes.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), at);
  return bytes;
}

/** Writes what the engine is told to do, for an engine that runs at one sample rate. */
export class EngineCommands {
  constructor(private readonly sampleRate: number) {}

  /** Has to come first. */
  configure(): Uint8Array {
    return message("configure", [f64(this.sampleRate)]);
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

  /** Playback carries on from the same beat in the new score. */
  setScore(score: EngineScore): Uint8Array {
    const { cycle, groupGains, tracks, regions } = score;
    return message("setScore", [
      u32(score.revision),
      this.frames(score.secondsPerBeat),
      this.frames(score.endSeconds),
      flag(cycle !== null),
      this.frames(cycle?.startSeconds ?? 0),
      this.frames(cycle?.endSeconds ?? 0),
      f32(score.masterGain),
      flag(score.isMetronomeOn),
      u32(score.pulseAudioId),
      u32(score.accentAudioId),
      u32(groupGains.length),
      ...groupGains.map(f32),
      u32(tracks.length),
      ...tracks.flatMap(({ gain, pan, group }) => [f32(gain), f32(pan), i32(group ?? NO_GROUP)]),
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

  /** Only for an engine that runs offline. */
  render(seconds: number): Uint8Array {
    return message("render", [u32(Math.round(seconds * this.sampleRate))]);
  }

  private clicks(clicks: readonly EngineClick[]): Field[] {
    return [
      u32(clicks.length),
      ...clicks.flatMap(({ atSeconds, isAccent }) => [this.frames(atSeconds), flag(isAccent)]),
    ];
  }

  private frames(seconds: number): Field {
    return f64(seconds * this.sampleRate);
  }
}
