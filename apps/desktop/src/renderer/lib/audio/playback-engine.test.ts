import { describe, expect, it } from "vitest";
import { PlaybackRequestState } from "./playback-request-state";
import { playbackEngine } from "./playback-engine";

describe("playbackEngine queries", () => {
  it("exposes playing state and current beat without subscribing", () => {
    expect(typeof playbackEngine.isPlaying()).toBe("boolean");
    expect(typeof playbackEngine.getCurrentBeat()).toBe("number");
    expect(Number.isFinite(playbackEngine.getCurrentBeat())).toBe(true);
  });

  it("returns null meter reads for unknown tracks", () => {
    expect(playbackEngine.readTrackWaveform("missing-track")).toBeNull();
    expect(playbackEngine.getTrackMeterLevels("missing-track")).toBeNull();
    expect(playbackEngine.advanceTrackMeter("missing-track", 16)).toBe(false);
    expect(playbackEngine.isTrackAudibleById("missing-track")).toBe(false);
  });
});

describe("PlaybackRequestState cancellation", () => {
  it("invalidates async play continuations after stop", () => {
    const requests = new PlaybackRequestState();
    const generation = requests.requestPlay();

    expect(requests.isCurrent(generation)).toBe(true);

    requests.cancel();

    expect(requests.isCurrent(generation)).toBe(false);
  });

  it("preserves playback intent across supersede for seek resume", () => {
    const requests = new PlaybackRequestState();
    const initial = requests.requestPlay();

    const shouldResume = requests.supersede();
    const next = requests.requestPlay();

    expect(shouldResume).toBe(true);
    expect(requests.isCurrent(initial)).toBe(false);
    expect(requests.isCurrent(next)).toBe(true);
  });

  it("invalidates pending wrap callbacks after stop", () => {
    const requests = new PlaybackRequestState();
    const wrapGeneration = requests.requestPlay();

    requests.cancel();

    expect(requests.isCurrent(wrapGeneration)).toBe(false);
  });
});
