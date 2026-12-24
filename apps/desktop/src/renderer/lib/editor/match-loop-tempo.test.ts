import { describe, expect, it } from "vitest";
import { audioClipSchema } from "@composer/song/project-file";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import { alignLoop, readLoop, tempoMatchToggle, toggleTempoMatch } from "./match-loop-tempo";

const LOOP_SECONDS = (16 * 60) / 123;

function matchedClip(overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: "loop",
    trackId: "trk",
    name: "Loop",
    startBeat: 4,
    assetPath: "assets/loop.wav",
    locked: false,
    ...alignLoop({ bpm: 123, beats: 16 }, LOOP_SECONDS, 100),
    ...overrides,
  };
}

describe("alignLoop", () => {
  it("covers whole bars at the project tempo", () => {
    const { durationBeats, alignment } = matchedClip();
    expect(durationBeats).toBe(16);
    expect(alignment).toMatchObject({ mode: "stretch" });
    expect(alignment!.sourceSecondsPerBeat).toBeCloseTo(60 / 123, 10);
  });

  it("keeps MP3 padding outside the clip instead of squeezing it in", () => {
    const { durationBeats, alignment } = alignLoop(
      { bpm: 123, beats: 16 },
      LOOP_SECONDS + 0.05,
      100,
    );
    expect(durationBeats).toBe(16);
    expect(alignment.sourceSecondsPerBeat).toBeCloseTo(60 / 123, 10);
  });
});

describe("readLoop", () => {
  it("leaves a full song alone, even with a BPM in its name", async () => {
    const song = { name: "Track_128bpm", assetPath: "assets/a.wav", durationSeconds: 180 };
    expect(await readLoop(song, 4)).toBeNull();
  });
});

describe("toggleTempoMatch", () => {
  it("plays the same slice at its original speed, and back", () => {
    const clip = matchedClip({
      durationBeats: 8,
      sourceOffsetBeats: 4,
      fadeInBeats: 1,
      loopLengthBeats: 4,
    });
    expect(tempoMatchToggle(clip, 100)).toBe("original");

    const original = toggleTempoMatch(clip, 100, 64);
    expect(original.alignment?.mode).toBe("keep");
    const seconds = (beats: number) => (beats * 60) / 100;
    expect(seconds(original.durationBeats)).toBeCloseTo((8 * 60) / 123, 8);
    expect(seconds(original.sourceOffsetBeats!)).toBeCloseTo((4 * 60) / 123, 8);

    expect(tempoMatchToggle(original, 100)).toBe("match");
    const again = toggleTempoMatch(original, 100, 64);
    expect(again.alignment?.mode).toBe("stretch");
    expect(again.durationBeats).toBeCloseTo(8, 8);
    expect(again.sourceOffsetBeats).toBeCloseTo(4, 8);
    expect(again.fadeInBeats).toBeCloseTo(1, 8);
    expect(again.loopLengthBeats).toBeCloseTo(4, 8);
  });

  it("still saves when a repeating loop no longer fits before the project end", () => {
    const original = toggleTempoMatch(
      matchedClip({
        ...alignLoop({ bpm: 90, beats: 16 }, (16 * 60) / 90, 120),
        startBeat: 44,
        durationBeats: 20,
        loopLengthBeats: 16,
        fadeOutBeats: 18,
      }),
      120,
      64,
    );
    expect(original).toMatchObject({ durationBeats: 20, fadeOutBeats: 20 });
    expect(original.loopLengthBeats).toBeUndefined();
    expect(audioClipSchema.safeParse(original).success).toBe(true);
  });

  it("has nothing to offer when the loop already plays at its own speed", () => {
    const clip = matchedClip(alignLoop({ bpm: 123, beats: 16 }, LOOP_SECONDS, 123));
    expect(tempoMatchToggle(clip, 123)).toBeNull();
    expect(tempoMatchToggle(clip, 100)).toBe("original");
  });

  it("does not offer a tempo for generated clips", () => {
    const generated = matchedClip({
      generationMetadata: {} as AudioClip["generationMetadata"],
    });
    expect(tempoMatchToggle(generated, 100)).toBeNull();
  });

  it("stays inside the project and ignores clips with nothing to match", () => {
    const slowDown = toggleTempoMatch(
      matchedClip(alignLoop({ bpm: 90, beats: 16 }, (16 * 60) / 90, 120)),
      120,
      20,
    );
    expect(slowDown.startBeat + slowDown.durationBeats).toBe(20);
    expect(tempoMatchToggle(matchedClip({ alignment: undefined }), 120)).toBeNull();
  });
});
