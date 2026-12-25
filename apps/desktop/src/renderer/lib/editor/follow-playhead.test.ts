import { describe, expect, it } from "vitest";
import { followPlayheadScrollLeft } from "./follow-playhead";

const view = { scrollLeft: 1000, widthPx: 400 };
const playing = (xPx: number) => ({ state: "playing" as const, xPx });
const stopped = (xPx: number) => ({ state: "stopped" as const, xPx });

describe("followPlayheadScrollLeft", () => {
  it("stays put while the playhead is in view", () => {
    expect(followPlayheadScrollLeft(playing(1100), playing(1101), view)).toBeNull();
  });

  it("turns the page when the playhead leaves, also when a cycle jumps back", () => {
    expect(followPlayheadScrollLeft(playing(1400), playing(1401), view)).toBe(1381);
    expect(followPlayheadScrollLeft(playing(1399), playing(200), view)).toBe(180);
  });

  it("leaves someone who scrolled away alone, also when the song stops", () => {
    expect(followPlayheadScrollLeft(playing(500), playing(501), view)).toBeNull();
    expect(followPlayheadScrollLeft(playing(500), stopped(501), view)).toBeNull();
  });

  it("shows the playhead when playback starts, or when it is moved while stopped", () => {
    expect(followPlayheadScrollLeft(stopped(500), playing(500), view)).toBe(480);
    expect(followPlayheadScrollLeft(stopped(500), stopped(0), view)).toBe(0);
    expect(followPlayheadScrollLeft(stopped(500), stopped(500), view)).toBeNull();
  });
});
