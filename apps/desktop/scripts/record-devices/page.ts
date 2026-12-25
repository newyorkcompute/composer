import * as Tone from "tone";
import { createTrackInsert, type TrackInsert } from "@composer/song/track-inserts";
import { createInsertNode } from "@/lib/audio/insert-nodes";
import { nativeSettings } from "@/lib/audio/native-score";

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

async function play(insert: TrackInsert, input: readonly Float32Array[]): Promise<Float32Array[]> {
  const frames = input[0]!.length;
  const buffer = await Tone.Offline(
    async ({ rawContext }) => {
      const node = createInsertNode(insert, SECONDS_PER_BEAT);
      node.output.toDestination();
      const sound = rawContext.createBuffer(2, frames, SAMPLE_RATE);
      input.forEach((side, index) => sound.copyToChannel(side as Float32Array<ArrayBuffer>, index));
      const source = rawContext.createBufferSource();
      source.buffer = sound;
      Tone.connect(source, node.input);
      source.start(LEAD_FRAMES / SAMPLE_RATE);
      await node.ready;
    },
    (LEAD_FRAMES + frames) / SAMPLE_RATE,
    2,
    SAMPLE_RATE,
  );
  return [0, 1].map((side) => buffer.getChannelData(side).slice(LEAD_FRAMES));
}

/** How loud the reverb is over time, for a click on its first sample. */
async function recordReverb() {
  const click = [0, 1].map(() => Float32Array.from({ length: REVERB_FRAMES }, (_, frame) => (frame === 0 ? 1 : 0)));
  const [samples] = await play(REVERB, click);
  const levels = Array.from({ length: REVERB_FRAMES / LEVEL_FRAMES }, (_, index) => {
    const part = samples!.subarray(index * LEVEL_FRAMES, (index + 1) * LEVEL_FRAMES);
    return Math.sqrt(part.reduce((sum, sample) => sum + sample ** 2, 0) / LEVEL_FRAMES);
  });
  return { settings: nativeSettings(REVERB), levelFrames: LEVEL_FRAMES, levels };
}

async function recordDevices() {
  const input = createInput();
  const devices = [];
  for (const insert of DEVICES) {
    const output = await play(insert, input);
    devices.push({ type: insert.type, settings: nativeSettings(insert), output: output.map(toBase64) });
  }
  return {
    sampleRate: SAMPLE_RATE,
    secondsPerBeat: SECONDS_PER_BEAT,
    leadFrames: LEAD_FRAMES,
    input: input.map(toBase64),
    devices,
    reverb: await recordReverb(),
  };
}

// `record.mjs` calls it.
Object.assign(window, { recordDevices });
