import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPiano, PIANO_FILE_SECONDS, pianoLayers, pianoRegion } from "./piano-samples";

describe("pianoRegion", () => {
  it("plays a recorded key at its own speed, and its neighbours retuned", () => {
    expect(pianoRegion(60, 0.8).playbackRate).toBe(1);
    expect(pianoRegion(61, 0.8)).toEqual({
      ...pianoRegion(60, 0.8),
      playbackRate: 2 ** (1 / 12),
    });
    expect(pianoRegion(59, 0.8).playbackRate).toBeCloseTo(2 ** (-1 / 12));
  });

  it("moves to a harder recording as notes are played harder", () => {
    const layers = [1, 48, 49, 76, 77, 104, 105, 127].map(
      (velocity) => pianoRegion(60, velocity / 127).layer,
    );
    expect(layers).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it("covers every MIDI pitch from within the file", () => {
    for (let pitch = 0; pitch <= 127; pitch += 1) {
      const { offsetSeconds, durationSeconds } = pianoRegion(pitch, 1);
      expect(offsetSeconds).toBeGreaterThanOrEqual(0);
      expect(offsetSeconds + durationSeconds).toBeLessThanOrEqual(PIANO_FILE_SECONDS);
    }
  });
});

describe("loadPiano", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("can be tried again after a failure, then decodes only once", async () => {
    const decodeAudioData = vi.fn(async () => ({}));
    vi.stubGlobal("OfflineAudioContext", class {
      decodeAudioData = decodeAudioData;
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadPiano()).rejects.toThrow("404");
    expect(pianoLayers()).toBeNull();

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })));
    await loadPiano();
    await loadPiano();
    expect(pianoLayers()).toHaveLength(4);
    expect(decodeAudioData).toHaveBeenCalledTimes(4);
  });
});
