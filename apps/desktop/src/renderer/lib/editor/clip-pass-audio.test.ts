import { afterEach, expect, it, vi } from "vitest";
import { addClipTake, playTakeBetween, reverseAudioClip, selectClipTake } from "@composer/song";
import { audioClip } from "@/lib/audio/native-test-song";
import { readClipPass } from "./clip-pass-audio";

const RATE = 100;
/** A second of each level, for the take in that file. */
const FILES: Record<string, number[]> = {
  "assets/one.wav": [0.1, 0.2, 0.3, 0.4],
  "assets/two.wav": [0.5, 0.6, 0.7, 0.8],
  "assets/short.wav": [0.9],
};
const decodeMono = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audio/decode-mono", () => ({ decodeMono, DEFAULT_SAMPLE_RATE: 100 }));
decodeMono.mockImplementation(async (path: string) => {
  const levels = FILES[path]!;
  return {
    mono: Float32Array.from({ length: levels.length * RATE }, (_, at) => levels[Math.floor(at / RATE)]!),
    sampleRate: RATE,
  };
});
const stretchAudioBuffer = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audio/stretch-audio-buffer", () => ({ stretchAudioBuffer }));
afterEach(() => vi.unstubAllGlobals());

const takes = addClipTake(audioClip("one"), { assetPath: "assets/two.wav", gain: 1, shiftBeats: 0 });
const combined = playTakeBetween(takes, { number: 1, startBeat: 0, endBeat: 1 });

/** What is heard in the middle of each beat, at 60 BPM. */
async function levels(clip: typeof combined) {
  const { samples } = await readClipPass(clip, 60);
  return [0, 1, 2, 3].map((beat) => Number(samples[(beat + 0.5) * RATE]!.toFixed(1)));
}

it("reads each part of a clip from the take that plays there", async () => {
  expect(await levels(takes)).toEqual([0.5, 0.6, 0.7, 0.8]);
  expect(await levels(combined)).toEqual([0.1, 0.6, 0.7, 0.8]);
  // A pass runs in the direction of the file, also when the clip plays it backwards.
  expect(await levels(reverseAudioClip(combined, 4))).toEqual([0.1, 0.6, 0.7, 0.8]);
});

it("reads each file once, however many parts it plays", async () => {
  decodeMono.mockClear();
  const back = playTakeBetween(combined, { number: 1, startBeat: 2, endBeat: 3 });
  expect(await levels(back)).toEqual([0.1, 0.6, 0.3, 0.8]);
  expect(decodeMono).toHaveBeenCalledTimes(2);
});

it("needs only the files that are heard", async () => {
  decodeMono.mockClear();
  const clip = { ...combined, durationBeats: 1, assetPath: "assets/gone.wav" };
  const { samples } = await readClipPass(clip, 60);
  expect(samples).toHaveLength(RATE);
  expect(decodeMono.mock.calls.map(([path]) => path)).toEqual(["assets/one.wav"]);

  const silent = { ...clip, otherTakes: clip.otherTakes!.map((take) => ({ ...take, shiftBeats: -2 })) };
  expect((await readClipPass(silent, 60)).samples).toEqual(new Float32Array(RATE));
});

it("reads other takes past the end of a shorter main one", async () => {
  const short = addClipTake(takes, { assetPath: "assets/short.wav", gain: 1, shiftBeats: 0 });
  const clip = playTakeBetween(short, { number: 1, startBeat: 2, endBeat: 4 });
  const { samples } = await readClipPass(clip, 60);
  expect(samples).toHaveLength(4 * RATE);
  expect([0.5, 1.5, 2.5, 3.5].map((beat) => samples[beat * RATE]!.toFixed(1))).toEqual(
    ["0.9", "0.0", "0.3", "0.4"],
  );
});

it("stretches a take that was made at another tempo, which keeps its pitch", async () => {
  class Buffer {
    private readonly channel: Float32Array;
    constructor({ length }: { length: number }) {
      this.channel = new Float32Array(length);
    }
    getChannelData = () => this.channel;
  }
  vi.stubGlobal("AudioBuffer", Buffer);
  stretchAudioBuffer.mockImplementation(async (buffer: Buffer, rate: number) => {
    const source = buffer.getChannelData();
    const stretched = new Buffer({ length: source.length / rate });
    stretched.getChannelData().forEach((_, at, channel) => (channel[at] = source[at * rate]!));
    return stretched;
  });
  const slow = addClipTake(audioClip("one", { durationBeats: 2 }), {
    assetPath: "assets/two.wav",
    gain: 1,
    shiftBeats: 0,
    alignment: {
      mode: "stretch",
      requestedDurationBeats: 2,
      requestedDurationSeconds: 2,
      driftMs: 0,
      driftBeats: 0,
      tempoBpm: 60,
      sourceSecondsPerBeat: 2,
      sourceDurationSeconds: 4,
    },
  });
  // At 60 BPM, take 1 has a beat for each second of its file, and take 2 one for every two.
  const clip = playTakeBetween(selectClipTake(slow, 1), { number: 2, startBeat: 1, endBeat: 2 });
  const { samples, secondsPerBeat } = await readClipPass(clip, 60);
  expect(secondsPerBeat).toBe(1);
  expect(stretchAudioBuffer).toHaveBeenCalledExactlyOnceWith(expect.anything(), 2, 0);
  expect([0.5, 1.25, 1.75].map((beat) => samples[beat * RATE]!.toFixed(1))).toEqual(
    ["0.1", "0.7", "0.8"],
  );
});
