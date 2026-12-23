import { describe, expect, it } from "vitest";
import { runAudioDspAnalysis } from "./audio-dsp";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";
import { detectKey } from "./key-detection";

const SAMPLE_RATE = 22_050;
const C4 = 60;

/** Each chord held for a second, with overtones and a decay like a plucked string. */
function renderChords(chords: number[][], detuneCents = 0): Float32Array {
  const samples = new Float32Array(chords.length * SAMPLE_RATE);
  chords.forEach((notes, index) => {
    for (const note of notes) {
      const frequency = 440 * 2 ** ((note - 69 + detuneCents / 100) / 12);
      for (let i = 0; i < SAMPLE_RATE; i += 1) {
        const time = i / SAMPLE_RATE;
        for (let overtone = 1; overtone <= 5; overtone += 1) {
          samples[index * SAMPLE_RATE + i]! +=
            (0.1 / overtone) *
            Math.exp(-2 * time) *
            Math.sin(2 * Math.PI * frequency * overtone * time);
        }
      }
    }
  });
  return samples;
}

const major = (root: number) => [root, root + 4, root + 7];
const minor = (root: number) => [root, root + 3, root + 7];
const popInMajor = (tonic: number) =>
  renderChords([major(tonic), major(tonic + 7), minor(tonic + 9), major(tonic + 5), major(tonic)]);
const cadenceInMinor = (tonic: number) =>
  renderChords([minor(tonic), minor(tonic + 5), minor(tonic + 7), minor(tonic)]);

function drumLoop(): Float32Array {
  const loop = new Float32Array(DRUM_SAMPLE_RATE * 8);
  const mix = (sound: Float32Array, seconds: number) => {
    const start = Math.round(seconds * DRUM_SAMPLE_RATE);
    for (let i = 0; i < sound.length && start + i < loop.length; i += 1) {
      loop[start + i]! += sound[i]!;
    }
  };
  const [kick, snare, hat] = [36, 38, 42].map((pitch) => renderDrum(pitch));
  for (let beat = 0; beat < 16; beat += 1) {
    mix(beat % 2 === 0 ? kick! : snare!, beat / 2);
    mix(hat!, beat / 2 + 0.25);
  }
  return loop;
}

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
