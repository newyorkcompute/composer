import { beforeEach, expect, it, vi } from "vitest";

const audio = vi.hoisted(() => ({
  starts: [] as number[],
  stop: vi.fn(),
  stamp: { contextTime: 9.95, performanceTime: 5000 },
}));
vi.mock("tone", () => ({ start: async () => undefined }));
vi.mock("./metronome-click", () => ({ renderMetronomeClick: async () => new Float32Array(4) }));
vi.mock("./live-audio-context", () => ({
  liveAudioContext: () => ({
    sampleRate: 48_000,
    currentTime: 10,
    destination: {},
    createBuffer: () => ({ getChannelData: () => new Float32Array(4) }),
    createBufferSource: () => ({
      connect: () => undefined,
      start: (time: number) => audio.starts.push(time),
      stop: audio.stop,
    }),
    getOutputTimestamp: () => audio.stamp,
  }),
}));

import { startCountIn } from "./count-in";

beforeEach(() => {
  audio.starts.length = 0;
});

it("clicks each beat of one bar, and says when the next bar is heard", async () => {
  const countIn = await startCountIn({ tempo: 120, timeSignature: { beatsPerBar: 3, beatUnit: 4 } });
  const [first] = audio.starts;
  expect(audio.starts.map((time) => time - first!)).toEqual([0, 0.5, 1].map((gap) => expect.closeTo(gap)));
  // What the context plays at 9.95 s is heard at 5000 ms.
  expect(countIn.getEndMs()).toBeCloseTo(5000 + (first! + 1.5 - 9.95) * 1000);
});

it("goes silent when cancelled", async () => {
  const countIn = await startCountIn({ tempo: 120, timeSignature: { beatsPerBar: 4, beatUnit: 4 } });
  countIn.cancel();
  expect(audio.stop).toHaveBeenCalledTimes(4);
});
