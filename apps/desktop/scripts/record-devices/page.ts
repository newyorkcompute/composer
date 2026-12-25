import * as Tone from "tone";
import { createTrackInsert } from "@composer/song/track-inserts";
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
];

/** Noise that is the same each time, after a moment of silence, and stops while echoes go on. */
function createInput(): Float32Array[] {
  let seed = 1;
  const next = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return (seed / 2_147_483_647 - 0.5) * 0.2;
  };
  return [0, 1].map(() =>
    Float32Array.from({ length: FRAMES }, (_, frame) => (frame >= 480 && frame < 1200 ? next() : 0)),
  );
}

const toBase64 = (samples: Float32Array) =>
  btoa(String.fromCharCode(...new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)));

async function recordDevices() {
  const input = createInput();
  const devices = [];
  for (const insert of DEVICES) {
    const buffer = await Tone.Offline(
      async ({ rawContext }) => {
        const node = createInsertNode(insert, SECONDS_PER_BEAT);
        node.output.toDestination();
        const sound = rawContext.createBuffer(2, FRAMES, SAMPLE_RATE);
        input.forEach((side, index) => sound.copyToChannel(side as Float32Array<ArrayBuffer>, index));
        const source = rawContext.createBufferSource();
        source.buffer = sound;
        Tone.connect(source, node.input);
        source.start();
        await node.ready;
      },
      FRAMES / SAMPLE_RATE,
      2,
      SAMPLE_RATE,
    );
    devices.push({
      type: insert.type,
      settings: nativeSettings(insert),
      output: [0, 1].map((side) => toBase64(buffer.getChannelData(side))),
    });
  }
  return { sampleRate: SAMPLE_RATE, secondsPerBeat: SECONDS_PER_BEAT, input: input.map(toBase64), devices };
}

// `record.mjs` calls it.
Object.assign(window, { recordDevices });
