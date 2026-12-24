import { describe, expect, it } from "vitest";
import { runAudioDspAnalysis } from "./audio-dsp";
import {
  CHORD_SAMPLE_RATE as SAMPLE_RATE,
  drumLoop,
  major,
  minor,
  renderChords,
} from "@composer/desktop/test/render-chords";
import { DRUM_SAMPLE_RATE } from "./drum-sounds";
import { detectKey } from "./key-detection";

const C4 = 60;

const popInMajor = (tonic: number) =>
  renderChords([major(tonic), major(tonic + 7), minor(tonic + 9), major(tonic + 5), major(tonic)]);
const cadenceInMinor = (tonic: number) =>
  renderChords([minor(tonic), minor(tonic + 5), minor(tonic + 7), minor(tonic)]);

describe("detectKey", () => {
  it.each([
    ["C", 0],
    ["D#", 3],
    ["F#", 6],
    ["A", 9],
  ])("finds %s major from chords", async (pitchClass, tonic) => {
    expect(await detectKey(popInMajor(C4 + tonic), SAMPLE_RATE)).toMatchObject({
      pitchClass,
      scale: "major",
    });
  });

  it.each([
    ["A", 9],
    ["C#", 1],
  ])("finds %s minor from chords", async (pitchClass, tonic) => {
    expect(await detectKey(cadenceInMinor(C4 + tonic), SAMPLE_RATE)).toMatchObject({
      pitchClass,
      scale: "minor",
    });
  });

  it("finds the key of audio tuned away from A440", async () => {
    const chords = [major(C4), major(C4 + 7), minor(C4 + 9), major(C4 + 5), major(C4)];
    expect(await detectKey(renderChords(chords, 40), SAMPLE_RATE)).toMatchObject({
      pitchClass: "C",
      scale: "major",
    });
  });

  it("finds no key in drums", async () => {
    expect(await detectKey(drumLoop(), DRUM_SAMPLE_RATE)).toBeNull();
  });

  it("finds no key in chords from unrelated keys", async () => {
    const chords = [major(C4), major(C4 + 8), minor(C4 + 4), minor(C4 + 10)];
    expect(await detectKey(renderChords(chords), SAMPLE_RATE)).toBeNull();
  });

  it("finds no key in a single note, silence or a very short clip", async () => {
    expect(await detectKey(renderChords([[69], [69]]), SAMPLE_RATE)).toBeNull();
    expect(await detectKey(new Float32Array(SAMPLE_RATE), SAMPLE_RATE)).toBeNull();
    expect(await detectKey(popInMajor(C4).slice(0, 4000), SAMPLE_RATE)).toBeNull();
  });

  it("reports the key in the analysis of a clip", async () => {
    const result = await runAudioDspAnalysis([popInMajor(C4)], SAMPLE_RATE, {
      sourceRange: { startSeconds: 0, endSeconds: 5, durationSeconds: 5 },
      analyzedCoverage: {
        requestedDurationSeconds: 5,
        analyzedDurationSeconds: 5,
        method: "full",
      },
      channelCount: 1,
      sourceSampleRate: SAMPLE_RATE,
    });
    expect(result.key).toMatchObject({ kind: "estimated", pitchClass: "C", scale: "major" });
  });
});
