import { afterAll, describe, expect, it } from "vitest";
import { stretchSamples } from "./stretch-samples";

const RATE = 48_000;

const tone = (hertz: number, seconds: number) =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, index) => 0.5 * Math.sin((2 * Math.PI * hertz * index) / RATE),
  );

/** From the middle, where the tone is steady. */
function pitchOf(samples: Float32Array): number {
  const middle = samples.subarray(samples.length / 4, (samples.length * 3) / 4);
  let crossings = 0;
  for (let index = 1; index < middle.length; index += 1) {
    if (middle[index - 1]! < 0 && middle[index]! >= 0) crossings += 1;
  }
  return (crossings * RATE) / middle.length;
}

describe("stretchSamples", () => {
  afterAll(() => {
    for (const name of [
      "sampleRate",
      "currentTime",
      "AudioWorkletProcessor",
      "registerProcessor",
    ]) {
      Reflect.deleteProperty(globalThis, name);
    }
  });

  it("changes the speed, and the pitch only by the semitones", async () => {
    const channels = [tone(440, 2), tone(660, 2)];
    const stretched = await stretchSamples({
      channels,
      sampleRate: RATE,
      rate: 2,
      semitones: 12,
    });
    expect(stretched.map(({ length }) => length)).toEqual([RATE, RATE]);
    expect(pitchOf(stretched[0]!)).toBeCloseTo(880, -1);
    expect(pitchOf(stretched[1]!)).toBeCloseTo(1320, -1);
  });
});
