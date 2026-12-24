import { describe, expect, it } from "vitest";
import type { AudioAnalysisResult } from "@composer/desktop/shared/audio-analysis-schema";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import {
  analysisAsPlayed,
  audioAnalysisClipContext,
  mapAudioAnalysisSourceRange,
  type AudioAnalysisTimelineContext,
} from "./audio-analysis-range";
import { chordsByBar } from "./chord-timeline";

/** Two seconds a bar. */
const timeline = { tempoBpm: 120, beatsPerBar: 4 };

const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  assetPath: "assets/loop.wav",
  startBeat: 8,
  durationBeats: 16,
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

/** Bars of the file: C, then Am with F from its third beat, then nothing clear, then G. */
const file = [
  { root: "C", quality: "major", startSeconds: 0, endSeconds: 2.05, confidence: 0.9 },
  { root: "A", quality: "minor", startSeconds: 2.05, endSeconds: 2.9, confidence: 0.8 },
  { root: "F", quality: "major", startSeconds: 2.9, endSeconds: 4, confidence: 0.7 },
  { root: "G", quality: "major", startSeconds: 6, endSeconds: 8, confidence: 0.6 },
] as const;

/** What the user would read, after analyzing just what the app would for this clip. */
function chart(played: AudioClip, context: AudioAnalysisTimelineContext = timeline): string {
  const mapped = mapAudioAnalysisSourceRange(audioAnalysisClipContext(played), context);
  if (!mapped.ok) throw new Error(mapped.message);
  const { range } = mapped;
  const result = analysisAsPlayed(
    {
      sourceRange: range,
      analyzedCoverage: {
        requestedDurationSeconds: range.durationSeconds,
        analyzedDurationSeconds: range.durationSeconds,
        method: "full",
      },
      key: { kind: "unknown", reason: "test" },
      chords: {
        kind: "estimated",
        method: "test",
        spans: file.filter(
          (span) => span.startSeconds < range.endSeconds && span.endSeconds > range.startSeconds,
        ),
      },
    } as unknown as AudioAnalysisResult,
    played,
  );
  return chordsByBar(result, played, context)
    .map(
      ({ bar, changes }) =>
        `${bar}: ${changes.map(({ beat, chord }) => `${chord?.name ?? "-"}@${beat}`).join(" ")}`,
    )
    .join(" | ");
}

describe("chordsByBar", () => {
  it("places chords on the bars and beats the clip plays them on", () => {
    expect(chart(clip)).toBe("3: C@1 | 4: Am@1 F@3 | 5: -@1 | 6: G@1");
  });

  it("starts partway through a bar, and partway through the file", () => {
    expect(chart({ ...clip, startBeat: 2, sourceOffsetBeats: 4, durationBeats: 4 })).toBe(
      "1: Am@3 | 2: F@1",
    );
  });

  it("follows the file's own tempo for a tempo-matched clip", () => {
    const alignment = { mode: "stretch", sourceSecondsPerBeat: 0.25 } as AudioClip["alignment"];
    expect(chart({ ...clip, alignment })).toBe("3: C@1 | 4: C@1 | 5: Am@1 | 6: F@1");
  });

  it("moves the chords of a repitched clip", () => {
    expect(chart({ ...clip, pitchSemitones: -2 })).toBe("3: A#@1 | 4: Gm@1 D#@3 | 5: -@1 | 6: F@1");
  });

  it("turns the chords of a reversed clip around", () => {
    expect(chart({ ...clip, reversedFromBeats: 16 })).toBe("3: G@1 | 4: -@1 | 5: F@1 Am@3 | 6: C@1");
  });

  it("goes once through a loop, or through the chosen bars of any repeat", () => {
    const looping = { ...clip, durationBeats: 32, loopLengthBeats: 8 };
    expect(chart(looping)).toBe("3: C@1 | 4: Am@1 F@3");
    const bars = (startBar: number, endBar: number) =>
      chart(looping, { ...timeline, barRange: { startBar, endBar } });
    expect(bars(7, 8)).toBe("8: Am@1 F@3");
    expect(bars(3, 6)).toBe("4: Am@1 F@3 | 5: C@1 | 6: Am@1 F@3");
  });

  it("counts quarter notes in a bar like 7/8", () => {
    expect(chart({ ...clip, startBeat: 0, durationBeats: 7 }, { ...timeline, beatsPerBar: 3.5 })).toBe(
      "1: C@1 | 2: C@1 Am@2 F@3",
    );
  });
});
