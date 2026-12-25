import { expect, it } from "vitest";

import { OfflineReplyReader } from "./status";
import {
  commands,
  countingAudio,
  region,
  renderOffline,
  SAMPLE_RATE,
  score,
  setUp,
  track,
} from "./test-engine";

const second = commands.render(1);

const peak = (samples: Float32Array) =>
  samples.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0);

it("starts exactly at the first beat, however late the song comes out", () => {
  const audio = countingAudio();
  for (const latencySeconds of [0, 0.0123, 1.5]) {
    const [left] = renderOffline([
      ...setUp(),
      commands.setScore(
        score({
          latencySeconds,
          // Held back by as much as the rest of the song would be.
          tracks: [track({ holdBackSeconds: latencySeconds })],
        }),
      ),
      commands.startOffline(),
      second,
    ]);
    expect(left).toHaveLength(SAMPLE_RATE);
    expect(peak(left.map((sample, frame) => sample - audio[frame]!))).toBeLessThan(1e-5);
  }
});

it("leaves out the limiter, and starts over with the next song", () => {
  const loud = score({ tracks: [track({ gain: 4 * Math.SQRT2 })] });
  const quiet = score({ revision: 2, regions: [region({ startSeconds: 0.5 })] });
  const [left] = renderOffline([
    ...setUp(new Float32Array(2 * SAMPLE_RATE).fill(0.5)),
    commands.setScore(loud),
    commands.startOffline(),
    second,
    commands.setScore(quiet),
    commands.startOffline(),
    second,
  ]);
  const [first, next] = [left.subarray(0, SAMPLE_RATE), left.subarray(SAMPLE_RATE)];
  expect(first[100]).toBeCloseTo(2, 5);
  expect(peak(next.subarray(0, SAMPLE_RATE / 2 - 1))).toBe(0);
  expect(next[SAMPLE_RATE / 2 + 100]).toBeCloseTo(0.5, 5);
});

it("has a device that moves by itself in its place at the first beat", () => {
  const rateHz = 0.25;
  const tremolo = { id: 1, type: "tremolo" as const, settings: [rateHz, 1, 0] };
  const [left] = renderOffline([
    ...setUp(new Float32Array(SAMPLE_RATE).fill(0.5)),
    commands.setScore(score({ tracks: [track({ devices: [tremolo] })] })),
    commands.startOffline(),
    second,
  ]);
  // Its volume glides, so it is a few milliseconds behind.
  for (const seconds of [0, 0.01, 0.5]) {
    const turn = 0.5 + 0.5 * Math.sin(2 * Math.PI * rateHz * seconds);
    expect(left[Math.round(seconds * SAMPLE_RATE)]).toBeCloseTo(0.5 * turn, 2);
  }
});

it("answers in full, whatever pieces the answer comes in", () => {
  const line = (text: string) => new TextEncoder().encode(`${text}\n`);
  const samples = Float32Array.of(0.1, 0.2, 0.3, 0.4);
  const output = [
    ...line('{"plugins":[{"id":1,"problem":"gone","isLoaded":false}],"frames":0}'),
    ...line('{"plugins":[],"frames":2}'),
    ...new Uint8Array(samples.buffer),
    ...line('{"plugins":[],"frames":0}'),
  ];
  for (const size of [1, 7, 60, output.length]) {
    const reader = new OfflineReplyReader();
    const replies = [];
    for (let at = 0; at < output.length; at += size) {
      replies.push(...reader.read(Uint8Array.from(output.slice(at, at + size))));
    }
    expect(replies).toEqual([
      { plugins: [{ id: 1, problem: "gone", isLoaded: false }], samples: new Float32Array(0) },
      { plugins: [], samples },
      { plugins: [], samples: new Float32Array(0) },
    ]);
  }
});
