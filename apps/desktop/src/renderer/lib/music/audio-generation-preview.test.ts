import { describe, expect, it } from "vitest";
import {
  resolveAudioGenerationBarRange,
} from "./audio-generation-preview";

describe("resolveAudioGenerationBarRange", () => {
  it("keeps an existing selection when the click lands inside it", () => {
    expect(
      resolveAudioGenerationBarRange({
        clickedBeat: 20,
        beatsPerBar: 4,
        projectLengthBars: 32,
        selectedRange: { startBar: 4, endBar: 8 },
      }),
    ).toEqual({ startBar: 4, endBar: 8 });
  });

  it("creates a four-bar range and clamps it at the project end", () => {
    expect(
      resolveAudioGenerationBarRange({
        clickedBeat: 29,
        beatsPerBar: 4,
        projectLengthBars: 8,
        selectedRange: null,
      }),
    ).toEqual({ startBar: 7, endBar: 8 });
  });
});
