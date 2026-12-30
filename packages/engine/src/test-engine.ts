import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

import { enginePath } from "../scripts/build.mjs";
import { EngineCommands } from "./commands";
import type { EngineBus, EngineRegion, EngineScore, EngineTrack } from "./score";
import {
  engineReportSchema,
  OfflineReplyReader,
  type EngineStatus,
  type OfflineReply,
  type PluginReport,
} from "./status";

export const SAMPLE_RATE = 48_000;
/** How long after a start the first beat comes out: the change fade, a cut's fade, the limiter. */
export const START_FRAMES = Math.ceil(0.013 * SAMPLE_RATE) + 0.005 * SAMPLE_RATE;

export const CLICK_ID = 1;
export const TONE_ID = 2;
export const PLUGIN_ID = 1;
export const testPluginPath = path.join(path.dirname(enginePath), "test-plugin.vst3");

export const TEST_INSTRUMENT = { path: testPluginPath, kind: "instrument" } as const;
export const TEST_EFFECT = {
  path: testPluginPath,
  classId: "436f6d706f7365725465737445666665",
  kind: "effect",
} as const;

export const commands = new EngineCommands(SAMPLE_RATE);

/** The test plugin's settings: its level, and how many frames late it sounds if that isn't zero. */
export function testPluginState(value: number, latencyFrames = 0): Uint8Array {
  const own = Buffer.alloc(latencyFrames > 0 ? 8 : 4);
  own.writeFloatLE(value);
  if (latencyFrames > 0) own.writeUInt32LE(latencyFrames, 4);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(own.length);
  // How long the sound's part is, that part, then the controls' part, which is the same here.
  return Buffer.concat([length, own, own]);
}

/** Each sample has its own value, so a sample in the output shows where it came from. */
export function countingAudio(frames = SAMPLE_RATE): Float32Array {
  return Float32Array.from({ length: frames }, (_, index) => (index + 1) / (2 * frames));
}

export function region(changes: Partial<EngineRegion> = {}): EngineRegion {
  return {
    track: 0,
    audioId: TONE_ID,
    startSeconds: 0,
    durationSeconds: 1,
    offsetSeconds: 0,
    isReversed: false,
    initialGain: 1,
    points: [],
    ...changes,
  };
}

/** In the center. The panner turns that down by 3 dB, and the gain takes it back. */
export function track(changes: Partial<EngineTrack> = {}): EngineTrack {
  return { gain: Math.SQRT2, pan: 0, group: null, devices: [], holdBackSeconds: 0, sends: [], ...changes };
}

export function bus(changes: Partial<EngineBus> = {}): EngineBus {
  return { gain: 1, devices: [], holdBackSeconds: 0, sends: [], ...changes };
}

/** One second of audio on one centered track, at 120 BPM in a song of four seconds. */
export function score(changes: Partial<EngineScore> = {}): EngineScore {
  return {
    revision: 1,
    secondsPerBeat: 0.5,
    endSeconds: 4,
    cycle: null,
    masterGain: 1,
    masterDevices: [],
    latencySeconds: 0,
    groups: [],
    effects: [],
    tracks: [track()],
    regions: [region()],
    notes: [],
    isMetronomeOn: false,
    clicks: [],
    pulseAudioId: CLICK_ID,
    accentAudioId: CLICK_ID,
    ...changes,
  };
}

/** Configured, with a short click and the audio that `region` plays. */
export function setUp(tone: Float32Array | readonly Float32Array[] = countingAudio()): Uint8Array[] {
  return [
    commands.configure(),
    ...commands.addAudio(CLICK_ID, { sides: [new Float32Array(100).fill(0.25)] }),
    ...commands.addAudio(TONE_ID, { sides: tone instanceof Float32Array ? [tone] : tone }),
  ];
}

export function play(fromSeconds = 0): Uint8Array {
  return commands.play({ id: 1, fromSeconds, countInSeconds: 0, countInClicks: [] });
}

function runOffline(messages: readonly Uint8Array[]): OfflineReply[] {
  const { status, stdout, stderr } = spawnSync(enginePath, ["--offline"], {
    input: Buffer.concat(messages),
    maxBuffer: 1 << 28,
  });
  if (status !== 0) throw new Error(stderr.toString());
  return new OfflineReplyReader().read(new Uint8Array(stdout));
}

/** Runs the commands offline and returns everything the engine says about plugins. */
export function reportsOf(messages: readonly Uint8Array[]): PluginReport[] {
  return runOffline(messages).flatMap(({ plugins }) => plugins);
}

/** Runs the commands offline and returns both sides of everything they render. */
export function renderOffline(messages: readonly Uint8Array[]): [Float32Array, Float32Array] {
  const replies = runOffline(messages);
  for (const report of replies.flatMap(({ plugins }) => plugins)) {
    if ("problem" in report) throw new Error(report.problem);
  }
  const samples = Float32Array.from(replies.flatMap((reply) => [...reply.samples]));
  return [samples.filter((_, index) => index % 2 === 0), samples.filter((_, index) => index % 2 === 1)];
}

/** Plays a score from `fromSeconds`, and returns it from the first beat on. */
export function renderSong(
  song: EngineScore,
  { seconds = 1.5, fromSeconds = 0, audio = setUp() } = {},
): [Float32Array, Float32Array] {
  const lead = START_FRAMES / SAMPLE_RATE;
  const sides = renderOffline([
    ...audio,
    commands.setScore(song),
    play(fromSeconds),
    commands.render(lead + seconds),
  ]);
  return [sides[0].subarray(START_FRAMES), sides[1].subarray(START_FRAMES)];
}

/** An engine that runs in real time without a device. */
export function startLiveEngine({ restAfterSeconds = 30 } = {}) {
  const child = spawn(enginePath, ["--output=clock", `--rest-after=${restAfterSeconds}`], { stdio: ["pipe", "pipe", "pipe"] });
  const exitCode = new Promise<number | null>((resolve) => child.once("exit", resolve));
  const plugins: PluginReport[] = [];
  const listeners = new Set<(status: EngineStatus) => void>();
  createInterface(child.stdout).on("line", (line) => {
    const report = engineReportSchema.parse(JSON.parse(line));
    if ("plugin" in report) plugins.push(report.plugin);
    else for (const listener of listeners) listener(report);
  });
  return {
    exitCode,
    /** Everything it has said about plugins. */
    plugins,
    send: (...messages: Uint8Array[]) => {
      for (const message of messages) child.stdin.write(message);
    },
    /** The next status that `matches`. */
    status: (matches: (status: EngineStatus) => boolean) =>
      new Promise<EngineStatus>((resolve) => {
        const listener = (status: EngineStatus) => {
          if (!matches(status)) return;
          listeners.delete(listener);
          resolve(status);
        };
        listeners.add(listener);
      }),
    close: () => {
      child.stdin.end();
      return exitCode;
    },
  };
}
