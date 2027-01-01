import { expect, it, vi } from "vitest";
import { addClipTake, playTakeBetween, reverseAudioClip } from "@composer/song";
import { audioClip } from "@/lib/audio/native-test-song";
import { readClipPass } from "./clip-pass-audio";

const RATE = 100;
/** A second of each level, for the take in that file. */
const FILES: Record<string, number[]> = {
  "assets/one.wav": [0.1, 0.2, 0.3, 0.4],
  "assets/two.wav": [0.5, 0.6, 0.7, 0.8],
};
vi.mock("@/lib/audio/decode-mono", () => ({
  decodeMono: async (path: string) => ({
    mono: Float32Array.from({ length: 4 * RATE }, (_, at) => FILES[path]![Math.floor(at / RATE)]!),
    sampleRate: RATE,
  }),
}));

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
