import { describe, expect, it } from "vitest";
import { PlaybackMeters } from "./playback-meters";

describe("PlaybackMeters", () => {
  it("returns null meter reads for unknown tracks", () => {
    const meters = new PlaybackMeters();

    expect(meters.readTrackWaveform("missing-track")).toBeNull();
    expect(meters.getTrackMeterLevels("missing-track")).toBeNull();
    expect(meters.advanceTrackMeter("missing-track", 16, true)).toBe(false);
  });
});
