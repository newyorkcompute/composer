import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@/lib/project";
import { trackCrossfades, withCrossfades } from "./clip-crossfades";

function clip(id: string, startBeat: number, durationBeats: number, overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id,
    trackId: "track",
    name: id,
    startBeat,
    durationBeats,
    assetPath: `assets/${id}.wav`,
    locked: false,
    ...overrides,
  };
}

describe("trackCrossfades", () => {
  it("fades one clip into the next where they overlap", () => {
    expect(trackCrossfades([clip("b", 3, 4), clip("a", 0, 4)])).toEqual([
      { outgoingId: "a", incomingId: "b", startBeat: 3, durationBeats: 1, curve: "equal-power" },
    ]);
  });

  it("leaves clips that only touch, or are layered, alone", () => {
    expect(trackCrossfades([clip("a", 0, 4), clip("b", 4, 4)])).toEqual([]);
    expect(trackCrossfades([clip("a", 0, 8), clip("inside", 2, 2)])).toEqual([]);
    expect(trackCrossfades([clip("a", 0, 4), clip("same start", 0, 6)])).toEqual([]);
    expect(trackCrossfades([clip("loop", 0, 4), clip("long overlap", 1, 8)])).toEqual([]);
  });

  it("keeps the level of one recording that carries on through the overlap", () => {
    const first = clip("a", 0, 4, { assetPath: "assets/take.wav" });
    const next = { assetPath: "assets/take.wav", sourceOffsetBeats: 3 };
    const curveWith = (overrides: Partial<AudioClip>) =>
      trackCrossfades([first, clip("b", 3, 4, { ...next, ...overrides })])[0]?.curve;

    expect(curveWith({})).toBe("equal-gain");
    expect(curveWith({ sourceOffsetBeats: 0 })).toBe("equal-power");
    expect(curveWith({ pitchSemitones: 2 })).toBe("equal-power");
    const timing = { fileSeconds: 8, tightened: 0, hits: [{ at: 1, to: 1.1 }] };
    expect(curveWith({ timing })).toBe("equal-power");
  });
});

describe("withCrossfades", () => {
  it("fades both sides, and a clip between two others at both ends", () => {
    const ramp = (beats: number) => ({ beats, curve: "equal-power" });
    const [a, b, c] = withCrossfades([clip("a", 0, 4), clip("b", 3, 4), clip("c", 5, 8)]);
    expect(a).toMatchObject({ crossfadeOut: ramp(1) });
    expect(b).toMatchObject({ crossfadeIn: ramp(1), crossfadeOut: ramp(2) });
    expect(c).toMatchObject({ crossfadeIn: ramp(2) });
  });

  it("uses the longest overlap when a clip has several", () => {
    const [a] = withCrossfades([clip("a", 0, 8), clip("b", 7, 8), clip("c", 6, 8)]);
    expect(a?.crossfadeOut?.beats).toBe(2);
  });

  it("keeps a fade that was set by hand", () => {
    const [a, b] = withCrossfades([clip("a", 0, 4, { fadeOutBeats: 0.5 }), clip("b", 3, 4)]);
    expect(a?.crossfadeOut).toBeUndefined();
    expect(b?.crossfadeIn).toBeDefined();
  });

  it("returns clips without crossfades unchanged", () => {
    const clips = [clip("a", 0, 4), clip("b", 4, 4)];
    expect(withCrossfades(clips)).toEqual(clips);
  });
});
