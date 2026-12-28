import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import type { SampleProfile } from "@composer/song/sample-profile";
import { buildFitBrief, type FitAspect } from "./fit-brief";

const CHORDS = [
  { root: "G", quality: "minor", confidence: 0.9 },
  { root: "D#", quality: "major", confidence: 0.9 },
  { root: "D", quality: "minor", confidence: 0.5 },
  { root: "A#", quality: "major", confidence: 0.9 },
] as const;

/** Four bars of two seconds, with kick on 1 and the and of 3, snare on 2 and 4, and eighths. */
const profile: SampleProfile = {
  assetPath: "assets/loop.wav",
  startSeconds: 0,
  endSeconds: 8,
  fileSeconds: 8,
  key: { root: "G", scale: "minor", confidence: 0.8 },
  chords: CHORDS.map((chord, bar) => ({
    ...chord,
    startSeconds: bar * 2,
    endSeconds: bar * 2 + 2,
  })),
  bass: [{ pitch: 43, startSeconds: 0, endSeconds: 1 }],
  drums: [0, 2, 4, 6].flatMap((bar) => [
    ...[0, 1.25].map((at) => ({ drum: "kick" as const, seconds: bar + at })),
    ...[0.5, 1.5].map((at) => ({ drum: "snare" as const, seconds: bar + at })),
    ...Array.from({ length: 8 }, (_, step) => ({ drum: "hat" as const, seconds: bar + step / 4 })),
  ]),
};

const loop: AudioClip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id: "loop",
  trackId: "track",
  name: "Loop",
  assetPath: profile.assetPath,
  startBeat: 0,
  durationBeats: 16,
  locked: false,
  sampleProfile: profile,
};

function brief(
  follow: FitAspect[],
  { clips = [loop], startBar = 0, endBar = 4, room = 1_000 } = {},
) {
  const timeline = { tempoBpm: 120, beatsPerBar: 4, barRange: { startBar, endBar } };
  return buildFitBrief(clips, follow, timeline, room);
}

describe("buildFitBrief", () => {
  it("names the chords as musicians write them, and which ones are unsure", () => {
    const { prompt, chords, rhythm } = brief(["chords"]);
    expect(prompt).toContain("one entry per bar: Gm, Eb, Dm, Bb. Then repeat");
    expect(chords).toEqual({ bars: "1: Gm, 2: Eb, 3: Dm, 4: Bb", unsureBars: "3" });
    expect(rhythm).toBeUndefined();
  });

  it("starts at the part's first bar and follows every pass of a loop", () => {
    const looped = { ...loop, durationBeats: 64, loopLengthBeats: 16 };
    const { chords } = brief(["chords"], { clips: [looped], startBar: 6, endBar: 10 });
    expect(chords?.bars).toBe("7: Dm, 8: Bb, 9: Gm, 10: Eb");
    const twice = brief(["chords"], { clips: [looped], endBar: 8 });
    expect(twice.prompt).toContain("one entry per bar: Gm, Eb, Dm, Bb. Then repeat");
    expect(twice.chords?.bars).toContain("8: Bb");
  });

  it("puts the groove into words", () => {
    expect(brief(["rhythm"]).rhythm).toBe(
      "kick on 1 and the and of 3, snare on 2 and 4 and hi-hat in steady eighths",
    );
    expect(brief(["rhythm"]).prompt).not.toContain("Gm");
  });

  it("takes each fact from the first clip that has it", () => {
    const drums = { ...loop, sampleProfile: { ...profile, key: undefined, chords: [], bass: [] } };
    const keys = { ...loop, sampleProfile: { ...profile, drums: [] } };
    const found = brief(["chords", "rhythm"], { clips: [drums, keys] });
    expect(found.key?.root).toBe("G");
    expect(found.chords?.bars).toContain("1: Gm");
    expect(found.rhythm).toContain("kick");
  });

  it("uses the bass notes of a sample without chords", () => {
    const bass = { ...loop, sampleProfile: { ...profile, chords: [] } };
    expect(brief(["chords"], { clips: [bass] }).bass).toBe("G, rest, rest, rest");
  });

  it("follows a repitched clip", () => {
    const { key, chords } = brief(["chords"], { clips: [{ ...loop, pitchSemitones: 2 }] });
    expect(key?.root).toBe("A");
    expect(chords?.bars).toContain("1: Am, 2: F");
  });

  it("never writes more than there is room for, and says what it left out", () => {
    const room = brief(["chords"]).prompt.indexOf(", Bb") + 1;
    const short = brief(["chords", "rhythm"], { room });
    expect(short.prompt.length).toBeLessThanOrEqual(room);
    expect(short.chords?.leftOutFrom).toBe(4);
    expect(short.prompt).not.toContain("repeat");
    expect(brief(["chords"], { room: 10 }).prompt).toBe("");
  });

  it("finds nothing in bars that the clip does not play", () => {
    const { chords, bass, rhythm } = brief(["chords", "rhythm"], { startBar: 8, endBar: 12 });
    expect([chords, bass, rhythm]).toEqual([undefined, undefined, undefined]);
  });
});
