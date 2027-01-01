import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import { generateWaveformPeaks } from "@/lib/audio/waveform-peaks";
import { takeLines, type TakeSound } from "./take-lines";

const RATE = 8000;
/** At 60 BPM a beat is a second. */
const SONG = { tempoBpm: 60, beatsPerBar: 4 };

function take(lengthBeats: number, sung: [from: number, to: number][], level = 0.5): TakeSound {
  const samples = new Float32Array(lengthBeats * RATE);
  for (const [from, to] of sung) {
    for (let at = from * RATE; at < to * RATE; at += 1) samples[at] = at % 2 ? level : -level;
  }
  const clip: AudioClip = {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: "clip",
    trackId: "voice",
    name: "Voice",
    startBeat: 0,
    durationBeats: lengthBeats,
    assetPath: "assets/voice.wav",
    locked: false,
  };
  return { clip, peaks: generateWaveformPeaks([samples], RATE) };
}

const starts = (lengthBeats: number, takes: TakeSound[], startBeat = 0) =>
  takeLines({ startBeat, lengthBeats }, takes, SONG).map((line) => Number(line.startBeat.toFixed(1)));

describe("takeLines", () => {
  it("cuts in the middle of the pauses, however loud each take is", () => {
    const sung: [number, number][] = [[0.5, 6], [7, 11.5]];
    expect(starts(12, [take(12, sung), take(12, sung, 0.05)])).toEqual([0, 6.5]);
  });

  it("finds a pause that one late take fills", () => {
    const sung: [number, number][] = [[0, 6], [6.4, 12]];
    const late: [number, number][] = [[0.4, 6.4], [6.8, 12]];
    expect(starts(12, [take(12, sung), take(12, sung), take(12, late)])).toEqual([0, 6.2]);
  });

  it("ignores silent takes and the gaps between words", () => {
    const words: [number, number][] = [[0, 3], [3.08, 6], [7, 12]];
    expect(starts(12, [take(12, words), take(12, [])])).toEqual([0, 6.5]);
  });

  it("keeps the longer of two pauses that are close together", () => {
    expect(starts(12, [take(12, [[0, 5], [5.3, 6], [7, 12]])])).toEqual([0, 6.5]);
  });

  it("cuts music without pauses at the song's bar lines", () => {
    expect(starts(10, [take(10, [[0, 10]])], 2)).toEqual([0, 2, 6]);
    // Less than a beat is left before the first bar line, which is no line of its own.
    expect(starts(8.5, [take(8.5, [[0, 8.5]])], 3.5)).toEqual([0, 4.5]);
  });

  it("covers the whole clip without gaps", () => {
    const lines = takeLines({ startBeat: 0, lengthBeats: 40 }, [take(40, [[0, 9], [10, 40]])], SONG);
    expect(lines[0]!.startBeat).toBe(0);
    expect(lines.at(-1)!.endBeat).toBe(40);
    lines.slice(1).forEach((line, index) => expect(line.startBeat).toBe(lines[index]!.endBeat));
  });
});
