import { describe, expect, it } from "vitest";
import { detectLoopTempo, foldTempoToward, readAsSongTempo } from "./loop-tempo";

const SAMPLE_RATE = 22_050;

function audio(durationSeconds: number, hitTimes: readonly number[] = []) {
  const mono = new Float32Array(Math.round(durationSeconds * SAMPLE_RATE));
  for (const time of hitTimes) {
    const start = Math.round(time * SAMPLE_RATE);
    for (let i = 0; i < SAMPLE_RATE * 0.05 && start + i < mono.length; i += 1) {
      mono[start + i] = Math.sin(i * 0.5) * Math.exp(-i / 200);
    }
  }
  return { name: "Loop", durationSeconds, mono, sampleRate: SAMPLE_RATE };
}

const beatTimes = (bpm: number, beats: number, offset = 0) =>
  Array.from({ length: beats }, (_, beat) => offset + (beat * 60) / bpm);

describe("detectLoopTempo", () => {
  it("reads the tempo of a loop cut to whole bars from its length, even a pad", () => {
    expect(detectLoopTempo(audio((16 * 60) / 123), 4)).toEqual({ bpm: 123, beats: 16 });
    expect(detectLoopTempo(audio((32 * 60) / 126), 4)).toEqual({ bpm: 126, beats: 32 });
  });

  it("allows for MP3 padding when the hits agree with the length", () => {
    const loop = audio((16 * 60) / 123 + 0.05, beatTimes(123, 16, 0.025));
    expect(detectLoopTempo(loop, 4)).toEqual({ bpm: 123, beats: 16 });
  });

  it("leaves one-shots, round lengths and ragged recordings alone", () => {
    expect(detectLoopTempo(audio(0), 4)).toBeNull();
    expect(detectLoopTempo(audio(0.6, [0]), 4)).toBeNull();
    // One bar at 123 BPM, 10 and 7.5 seconds all match a whole BPM by chance.
    expect(detectLoopTempo(audio((4 * 60) / 123, [0]), 4)).toBeNull();
    expect(detectLoopTempo(audio(10), 4)).toBeNull();
    expect(detectLoopTempo(audio(7.5), 4)).toBeNull();
    expect(detectLoopTempo(audio(5.3, beatTimes(123, 10)), 4)).toBeNull();
  });

  it("accepts a one-bar or round-length loop when its hits keep time", () => {
    expect(detectLoopTempo(audio((4 * 60) / 123, beatTimes(246, 8)), 4)).toEqual({
      bpm: 123,
      beats: 4,
    });
    expect(detectLoopTempo(audio(8, beatTimes(120, 16)), 4)).toEqual({ bpm: 120, beats: 16 });
  });

  it("reads a loop in 3/4 as bars of three beats", () => {
    const loop = audio((12 * 60) / 123);
    expect(detectLoopTempo(loop, 3)).toEqual({ bpm: 123, beats: 12 });
    expect(detectLoopTempo(loop, 4)).not.toEqual({ bpm: 123, beats: 12 });
  });

  it("trusts a tempo in the name", () => {
    expect(detectLoopTempo({ ...audio(7), name: "Drums_120bpm" }, 4)).toEqual({
      bpm: 120,
      beats: 14,
    });
    expect(detectLoopTempo({ ...audio(0.4), name: "Kick 120 BPM" }, 4)).toBeNull();
  });
});

describe("foldTempoToward", () => {
  it("uses half or double time when that is closer to the project", () => {
    expect(foldTempoToward({ bpm: 174, beats: 32 }, 90)).toEqual({ bpm: 87, beats: 16 });
    expect(foldTempoToward({ bpm: 80, beats: 8 }, 150)).toEqual({ bpm: 160, beats: 16 });
    expect(foldTempoToward({ bpm: 123, beats: 16 }, 120)).toEqual({ bpm: 123, beats: 16 });
  });
});

describe("readAsSongTempo", () => {
  it("keeps the tempo in the name, and otherwise picks a common one", () => {
    expect(readAsSongTempo({ bpm: 174, beats: 32 }, "Break 174bpm")).toEqual({ bpm: 174, beats: 32 });
    expect(readAsSongTempo({ bpm: 168, beats: 32 }, "Loop")).toEqual({ bpm: 84, beats: 16 });
    expect(readAsSongTempo({ bpm: 124, beats: 32 }, "Loop")).toEqual({ bpm: 124, beats: 32 });
    expect(readAsSongTempo({ bpm: 140, beats: 32 }, "Loop")).toEqual({ bpm: 140, beats: 32 });
  });
});
