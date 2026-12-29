import * as Tone from "tone";
import { createTrackInsert, type StockInsert } from "@composer/song/track-inserts";
import { createInsertNode } from "@/lib/audio/insert-nodes";
import { insertAutomationTarget, type TrackAutomationTarget } from "@composer/song/automation-targets";
import type { TrackAutomation } from "@composer/song/track-automation";
import { buildControlSchedule } from "@/lib/audio/insert-automation";
import { NotePlayer } from "@/lib/audio/note-player";
import { nativeMixSetting, nativeSettings } from "@/lib/audio/native-score";
import { applyTrackAutomationSchedule, scheduleParam } from "@/lib/audio/track-automation-audio";
import { SYNTH_PATCHES, type SynthInstrumentId } from "@/lib/audio/synth-patches";
import { TrackPanner } from "@/lib/audio/track-panner";

const SAMPLE_RATE = 48_000;
const FRAMES = 2400;
/**
 * Much faster than any song, so that a short recording has several echoes. A quarter of a beat is
 * 603.5 samples and a hair more: the browser rounds a delay to 1/32 of a sample, and the native
 * engine doesn't.
 */
const SECONDS_PER_BEAT = 603.50001 / SAMPLE_RATE / 0.25;

const DEVICES = [
  {
    ...createTrackInsert("eq"),
    lowDb: 6,
    lowMidDb: -9,
    lowMidQ: 2,
    highMidDb: 7,
    highMidQ: 0.7,
    highDb: -5,
  },
  { ...createTrackInsert("filter"), lowCutHz: 300, highCutHz: 4000, resonanceDb: 9 },
  { ...createTrackInsert("delay"), timeBeats: 0.25, feedback: 0.6, wet: 0.4 },
  { ...createTrackInsert("compressor"), thresholdDb: -40, ratio: 6, attackSeconds: 0.002, releaseSeconds: 0.05 },
];

const SONG = { endBeat: FRAMES / SAMPLE_RATE / SECONDS_PER_BEAT, secondsPerBeat: SECONDS_PER_BEAT };
const WINDOW = { windowStartBeat: 0, windowEndBeat: SONG.endBeat, secondsPerBeat: SECONDS_PER_BEAT };

type Points = [beat: number, value: number][];

const lane = (target: TrackAutomationTarget, points: Points) => ({
  target,
  enabled: true,
  interpolation: "linear" as const,
  points: points.map(([beat, value], index) => ({ id: `ap-${index}`, beat, value })),
});

/** Devices whose knobs move while the sound plays, some with a jump at the first point. */
const MOVING: [insert: StockInsert, curves: Record<string, Points>][] = [
  [
    { ...createTrackInsert("eq"), lowMidDb: 9, highDb: -6 },
    { lowMidHz: [[0, 200], [0.5, 2000]], highDb: [[0.25, 12], [0.4, 0]], highMidQ: [[0, 0.5], [0.6, 6]] },
  ],
  [createTrackInsert("filter"), { highCutHz: [[0, 20000], [0.4, 500]], resonanceDb: [[0.1, 0], [0.5, 12]] }],
  [
    { ...createTrackInsert("delay"), timeBeats: 0.25 },
    // The browser is a block late with the feedback, so it jumps before there is an echo.
    { feedback: [[0.35, 0.8]], wet: [[0.1, 0.1], [0.5, 1]] },
  ],
  [
    { ...createTrackInsert("compressor"), thresholdDb: -40, ratio: 6, attackSeconds: 0.002, releaseSeconds: 0.05 },
    { thresholdDb: [[0.2, -50], [0.5, -10]] },
  ],
];

const curvesOf = (insert: StockInsert, curves: Record<string, Points>): TrackAutomation =>
  Object.entries(curves).map(([name, points]) => lane(insertAutomationTarget(insert, name)!, points));

const MIX = {
  inserts: [],
  volume: 0.5,
  pan: -0.5,
  automation: [
    lane("track.volume", [[0.25, 1], [0.6, 0.1]]),
    lane("track.pan", [[0, -1], [0.7, 1]]),
  ],
};

/** Its tail is new noise each time, so only the loudness of that can be compared. */
const REVERB = { ...createTrackInsert("reverb"), decaySeconds: 0.5, preDelaySeconds: 0.03, wet: 1 };
const REVERB_FRAMES = 0.6 * SAMPLE_RATE;
const LEVEL_FRAMES = 960;
/** A device runs this long before its sound begins, because a compressor has to settle. */
const LEAD_FRAMES = 128 * 256;

/** Noise that is the same each time, after a moment of silence. It gets quieter, and then stops. */
function createInput(): Float32Array[] {
  let seed = 1;
  const next = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return (seed / 2_147_483_647 - 0.5) * 0.2;
  };
  return [0, 1].map(() =>
    Float32Array.from({ length: FRAMES }, (_, frame) => (frame < 480 ? 0 : frame < 1000 ? next() : frame < 1500 ? next() / 8 : 0)),
  );
}

const toBase64 = (samples: Float32Array) =>
  btoa(String.fromCharCode(...new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)));

type Node = { input: Tone.ToneAudioNode; output: Tone.ToneAudioNode; ready?: Promise<void> };

/** `createNode` gets the time at which the input begins. */
async function play(
  createNode: (startTime: number) => Node,
  input: readonly Float32Array[],
): Promise<Float32Array[]> {
  const frames = input[0]!.length;
  const startTime = LEAD_FRAMES / SAMPLE_RATE;
  const buffer = await Tone.Offline(
    async ({ rawContext }) => {
      const node = createNode(startTime);
      node.output.toDestination();
      const sound = rawContext.createBuffer(2, frames, SAMPLE_RATE);
      input.forEach((side, index) => sound.copyToChannel(side as Float32Array<ArrayBuffer>, index));
      const source = rawContext.createBufferSource();
      source.buffer = sound;
      Tone.connect(source, node.input);
      source.start(startTime);
      await node.ready;
    },
    (LEAD_FRAMES + frames) / SAMPLE_RATE,
    2,
    SAMPLE_RATE,
  );
  return [0, 1].map((side) => buffer.getChannelData(side).slice(LEAD_FRAMES));
}

const createDevice = (insert: StockInsert, automation: TrackAutomation) => (startTime: number) => {
  const node = createInsertNode(insert, SECONDS_PER_BEAT);
  for (const control of node.controls) {
    const schedule = buildControlSchedule(control, insert, automation, WINDOW);
    if (schedule) scheduleParam(control.param, schedule, startTime);
  }
  return node;
};

function createMix(startTime: number): Node {
  const panner = new TrackPanner(MIX.pan);
  const output = new Tone.Gain(MIX.volume);
  panner.output.connect(output);
  applyTrackAutomationSchedule({
    volumeParam: output.gain,
    panParam: panner.pan,
    track: MIX,
    ...WINDOW,
    audioStartTime: startTime,
  });
  return { input: panner.input, output };
}

/** How loud the reverb is over time, for a click on its first sample. */
async function recordReverb() {
  const click = [0, 1].map(() => Float32Array.from({ length: REVERB_FRAMES }, (_, frame) => (frame === 0 ? 1 : 0)));
  const [samples] = await play(createDevice(REVERB, []), click);
  const levels = Array.from({ length: REVERB_FRAMES / LEVEL_FRAMES }, (_, index) => {
    const part = samples!.subarray(index * LEVEL_FRAMES, (index + 1) * LEVEL_FRAMES);
    return Math.sqrt(part.reduce((sum, sample) => sum + sample ** 2, 0) / LEVEL_FRAMES);
  });
  return { settings: nativeSettings(REVERB, [], SONG), levelFrames: LEVEL_FRAMES, levels };
}

async function recordDevices() {
  const input = createInput();
  const record = async (insert: StockInsert, automation: TrackAutomation) => {
    const output = await play(createDevice(insert, automation), input);
    const settings = nativeSettings(insert, automation, SONG);
    return { type: insert.type, settings, output: output.map(toBase64) };
  };
  const devices = [];
  for (const insert of DEVICES) devices.push(await record(insert, []));
  const movingDevices = [];
  for (const [insert, curves] of MOVING) movingDevices.push(await record(insert, curvesOf(insert, curves)));
  const mix = {
    gain: nativeMixSetting(MIX, "track.volume", SONG),
    pan: nativeMixSetting(MIX, "track.pan", SONG),
    output: (await play(createMix, input)).map(toBase64),
  };
  return {
    sampleRate: SAMPLE_RATE,
    secondsPerBeat: SECONDS_PER_BEAT,
    leadFrames: LEAD_FRAMES,
    input: input.map(toBase64),
    devices,
    movingDevices,
    mix,
    reverb: await recordReverb(),
  };
}

/** Two of one pitch overlap, and the first one's end lets go of the first. In frames. */
const NOTES = [
  { pitch: 45, velocity: 1, start: 96, end: 1200 },
  { pitch: 45, velocity: 0.5, start: 480, end: 2000 },
  { pitch: 88, velocity: 0.4, start: 720, end: 1500 },
];
const RECORDING = { sampleRate: 44_100, playbackRate: 1.3, level: 0.8, start: 96 };

async function recordOffline(
  frames: number,
  schedule: (context: OfflineAudioContext) => void,
): Promise<string> {
  const context = new OfflineAudioContext(1, frames, SAMPLE_RATE);
  schedule(context);
  return toBase64((await context.startRendering()).getChannelData(0));
}

/** The synths, and a recording that plays at another speed, as the piano's and the drums' do. */
async function recordInstruments() {
  const synths = [];
  for (const id of Object.keys(SYNTH_PATCHES) as SynthInstrumentId[]) {
    const output = await recordOffline(FRAMES, (context) => {
      const player = new NotePlayer(id, context.destination);
      for (const { pitch, velocity, start } of NOTES) {
        player.noteOn(pitch, start / SAMPLE_RATE, velocity);
      }
      for (const { pitch, end } of NOTES) player.noteOff(pitch, end / SAMPLE_RATE);
    });
    synths.push({ id, patch: SYNTH_PATCHES[id], output });
  }
  const [audio] = createInput();
  const output = await recordOffline(FRAMES, (context) => {
    const buffer = context.createBuffer(1, FRAMES, RECORDING.sampleRate);
    buffer.copyToChannel(audio as Float32Array<ArrayBuffer>, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = RECORDING.playbackRate;
    const level = context.createGain();
    level.gain.value = RECORDING.level;
    source.connect(level).connect(context.destination);
    source.start(RECORDING.start / SAMPLE_RATE);
  });
  return { notes: NOTES, synths, recording: { ...RECORDING, audio: toBase64(audio!), output } };
}

// `record.mjs` calls them.
Object.assign(window, { recordDevices, recordInstruments });
