import { describe, expect, it } from "vitest";
import { resolveStopBeat } from "./playback-stop-beat";

describe("resolveStopBeat", () => {
  it("freezes at the live transport beat while playing", () => {
    expect(resolveStopBeat("playing", 0, 12.5)).toBe(12.5);
  });

  it("preserves the marker beat when already stopped", () => {
    expect(resolveStopBeat("stopped", 8, 16)).toBe(8);
  });

  it("preserves the marker beat when paused", () => {
    expect(resolveStopBeat("paused", 4, 9)).toBe(4);
  });
});
