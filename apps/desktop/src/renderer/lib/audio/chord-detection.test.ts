import { describe, expect, it } from "vitest";
import {
  CHORD_SAMPLE_RATE,
  drumLoop,
  major,
  minor,
  renderChords,
} from "@composer/desktop/test/render-chords";
import { runAudioDspAnalysis } from "./audio-dsp";
import { detectChords } from "./chord-detection";
import { DRUM_SAMPLE_RATE } from "./drum-sounds";

const C4 = 60;

/** Two seconds each, over a bass note. */
function held(...chords: number[][]): number[][] {
  return chords.flatMap((notes) => {
    const voiced = [notes[0]! - 24, ...notes];
    return [voiced, voiced];
  });
}

const pop = held(major(C4), major(C4 + 7), minor(C4 + 9), major(C4 + 5));

async function names(samples: Float32Array): Promise<string[] | null> {
  const chords = await detectChords(samples, CHORD_SAMPLE_RATE);
  return chords?.map(({ root, quality }) => `${root} ${quality}`) ?? null;
}

describe("detectChords", () => {
  it("names chords in order and says when each starts", async () => {
    const chords = await detectChords(renderChords(pop), CHORD_SAMPLE_RATE);
    expect(chords).toMatchObject([
      { root: "C", quality: "major" },
      { root: "G", quality: "major" },
      { root: "A", quality: "minor" },
      { root: "F", quality: "major" },
    ]);
    chords!.forEach(({ startSeconds, confidence }, index) => {
      expect(Math.abs(startSeconds - index * 2)).toBeLessThan(0.3);
      expect(confidence).toBeGreaterThan(0.5);
    });
    expect(chords!.at(-1)!.endSeconds).toBeCloseTo(8, 1);
  });

  it.each([1, 6, 11])("names them %i semitones up", async (semitones) => {
    const found = await names(
      renderChords(pop.map((notes) => notes.map((note) => note + semitones))),
    );
    const roots = "C C# D D# E F F# G G# A A# B".split(" ");
    const at = (step: number) => roots[(step + semitones) % 12];
    expect(found).toEqual([
      `${at(0)} major`,
      `${at(7)} major`,
      `${at(9)} minor`,
      `${at(5)} major`,
    ]);
  });

  it("follows audio tuned away from A440", async () => {
    expect(await names(renderChords(pop, 40))).toEqual([
      "C major",
      "G major",
      "A minor",
      "F major",
    ]);
  });

  it("finds no chords in drums, a bassline or silence", async () => {
    expect(await detectChords(drumLoop(), DRUM_SAMPLE_RATE)).toBeNull();
    expect(await names(renderChords([[36], [43], [45], [41]]))).toBeNull();
    expect(await names(new Float32Array(CHORD_SAMPLE_RATE))).toBeNull();
    expect(await names(new Float32Array(0))).toBeNull();
  });

  it("still names the chords of a clip that ends in silence", async () => {
    const samples = new Float32Array(20 * CHORD_SAMPLE_RATE);
    samples.set(renderChords(pop));
    expect(await names(samples)).toEqual(["C major", "G major", "A minor", "F major"]);
  });

  it("reports chords by their place in the file", async () => {
    const result = await runAudioDspAnalysis([renderChords(pop)], CHORD_SAMPLE_RATE, {
      sourceRange: { startSeconds: 30, endSeconds: 38, durationSeconds: 8 },
      analyzedCoverage: {
        requestedDurationSeconds: 8,
        analyzedDurationSeconds: 8,
        method: "full",
      },
      channelCount: 1,
      sourceSampleRate: CHORD_SAMPLE_RATE,
    });
    expect(result.chords).toMatchObject({
      kind: "estimated",
      spans: [{ root: "C", startSeconds: 30 }, {}, {}, { root: "F" }],
    });
  });
});
