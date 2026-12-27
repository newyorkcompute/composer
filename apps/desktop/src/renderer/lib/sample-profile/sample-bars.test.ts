import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import type { SampleProfile } from "@composer/song/sample-profile";
import { correctSample } from "./correct-sample";
import { drumPatterns, formatBarList, sampleBars } from "./sample-bars";

/** Two seconds a bar. */
const timeline = { tempoBpm: 120, beatsPerBar: 4 };

const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  assetPath: "assets/loop.wav",
  startBeat: 8,
  durationBeats: 8,
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

/** Two bars: C, then Am with a bass note on its third beat, and a kick on each downbeat. */
const profile: SampleProfile = {
  assetPath: clip.assetPath,
  startSeconds: 0,
  endSeconds: 4,
  fileSeconds: 4,
  chords: [
    { root: "C", quality: "major", startSeconds: 0, endSeconds: 2, confidence: 0.9 },
    { root: "A", quality: "minor", startSeconds: 2, endSeconds: 4, confidence: 0.8 },
  ],
  bass: [
    { pitch: 36, startSeconds: 0.02, endSeconds: 1 },
    { pitch: 33, startSeconds: 3, endSeconds: 3.5 },
  ],
  drums: [
    { drum: "kick", seconds: 0.01 },
    // A little early, so it belongs to the next bar.
    { drum: "kick", seconds: 1.99 },
  ],
};

const read = (played: AudioClip, known = profile) =>
  sampleBars(known, played, timeline).map(({ bar, chords, bass, drums }) =>
    [
      bar,
      ...chords.map(({ beat, chord }) => `${chord?.name ?? "-"}@${beat}`),
      ...bass.map(({ name, beat, beats }) => `${name}@${beat}:${beats}`),
      drums.kick ?? "",
    ].join(" "),
  );

describe("sampleBars", () => {
  it("puts chords, bass and drums on the bars and beats that play them", () => {
    expect(read(clip)).toEqual([
      "3 C@1 C2@1:2 x...............",
      "4 Am@1 A1@3:1 x...............",
    ]);
  });

  it("follows a clip that is cut, repitched, looped or reversed", () => {
    expect(read({ ...clip, sourceOffsetBeats: 4, durationBeats: 4 })).toEqual([
      "3 Am@1 A1@3:1 ",
    ]);
    expect(read({ ...clip, pitchSemitones: 2 })[0]).toBe("3 D@1 D2@1:2 x...............");
    expect(read({ ...clip, durationBeats: 32, loopLengthBeats: 8 })).toEqual(read(clip));
    expect(read({ ...clip, reversedFromBeats: 8 }).map((bar) => bar.split(" ")[1])).toEqual([
      "Am@1",
      "C@1",
    ]);
  });
});

describe("a bass note that the clip cuts into", () => {
  // The first note plays from 0.02 to 1 second, which is two beats.
  it("lasts for as long as the clip plays it", () => {
    expect(read({ ...clip, durationBeats: 1 })[0]).toContain("C2@1:1");
    expect(read({ ...clip, sourceOffsetBeats: 1, durationBeats: 4 })[0]).toContain("C2@1:1");
    expect(read({ ...clip, durationBeats: 7, reversedFromBeats: 8 })[1]).toContain("C2@3:1");
  });

  it("is left out when only its last moment plays", () => {
    expect(read({ ...clip, sourceOffsetBeats: 1.95, durationBeats: 2 })[0]).not.toContain("C2");
  });
});

describe("drumPatterns", () => {
  it("lists each different bar once", () => {
    const bar = (number: number, kick: string) => ({
      bar: number,
      chords: [],
      bass: [],
      drums: kick ? { kick } : {},
    });
    const patterns = drumPatterns([bar(1, "x..."), bar(2, "xx.."), bar(3, "xx.."), bar(4, "")]);
    expect(patterns.map(({ bars, drums }) => [bars, drums.kick])).toEqual([
      [[2, 3], "xx.."],
      [[1], "x..."],
    ]);
  });

  it("writes neighboring bars as a range", () => {
    expect(formatBarList([1, 2, 3, 5, 7, 8])).toBe("1–3, 5, 7–8");
  });
});

describe("correctSample", () => {
  const chord = { root: "F", quality: "major" } as const;
  const correct = (played: AudioClip, startBeat: number, endBeat: number) => {
    const corrected = correctSample(profile, played, timeline.tempoBpm, {
      type: "chord",
      startBeat,
      endBeat,
      chord,
    });
    return corrected && read(played, corrected).map((bar) => bar.replace(/ [A-G]\d.*| x.*/, ""));
  };

  it("shows a corrected chord where the user put it", () => {
    expect(correct(clip, 10, 12)).toEqual(["3 C@1 F@3", "4 Am@1"]);
    expect(correct({ ...clip, pitchSemitones: 2 }, 8, 12)?.[0]).toBe("3 F@1");
    expect(correct({ ...clip, reversedFromBeats: 8 }, 8, 12)).toEqual(["3 F@1", "4 C@1"]);
  });

  it("corrects the same bar in every repeat of a loop", () => {
    const looped = { ...clip, durationBeats: 32, loopLengthBeats: 8 };
    expect(correct(looped, 16, 20)).toEqual(["3 F@1", "4 Am@1"]);
  });

  it("refuses bars the clip does not play", () => {
    expect(correct(clip, 0, 4)).toBeNull();
    expect(correct(clip, 16, 20)).toBeNull();
  });

  it("keeps the key as recorded when the clip plays higher", () => {
    const corrected = correctSample(profile, { ...clip, pitchSemitones: 2 }, 120, {
      type: "key",
      root: "D",
      scale: "major",
    });
    expect(corrected?.key).toEqual({ root: "C", scale: "major", confidence: 1, byHand: true });
  });
});
