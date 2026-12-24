import { describe, expect, it } from "vitest";
import { PlaybackMeters } from "./playback-meters";

describe("PlaybackMeters", () => {
  it("returns null meter reads for unknown tracks", () => {
    const meters = new PlaybackMeters();

    expect(meters.readWaveform("missing-track")).toBeNull();
    expect(meters.getLevels("missing-track")).toBeNull();
    expect(meters.advance("missing-track", 16, true)).toBe(false);
  });
});
