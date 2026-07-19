import { describe, expect, it } from "vitest";
import {
  applyAudioGenerationBarCount,
  AUDIO_GENERATION_BAR_PRESETS,
  resizeAudioGenerationRangeEnd,
  resizeAudioGenerationRangeStart,
} from "./audio-generation-range";

describe("AUDIO_GENERATION_BAR_PRESETS", () => {
  it("exposes the supported bar-count presets", () => {
    expect(AUDIO_GENERATION_BAR_PRESETS).toEqual([2, 4, 8, 16]);
  });
});

describe("applyAudioGenerationBarCount", () => {
  it("preserves startBar and applies the requested bar count", () => {
    expect(
      applyAudioGenerationBarCount({ startBar: 4, endBar: 8 }, 4, 32),
    ).toEqual({ startBar: 4, endBar: 8 });
  });

  it("clamps the end at the project length", () => {
    expect(
      applyAudioGenerationBarCount({ startBar: 5, endBar: 9 }, 8, 8),
    ).toEqual({ startBar: 5, endBar: 8 });
  });

  it("clamps start to the final valid bar when it is at or after the project end", () => {
    expect(
      applyAudioGenerationBarCount({ startBar: 12, endBar: 16 }, 4, 8),
    ).toEqual({ startBar: 7, endBar: 8 });
  });

  it("enforces a minimum one-bar range", () => {
    expect(
      applyAudioGenerationBarCount({ startBar: 2, endBar: 6 }, 0, 16),
    ).toEqual({ startBar: 2, endBar: 3 });
  });

  it("floors fractional bar counts and rejects non-finite values", () => {
    expect(
      applyAudioGenerationBarCount({ startBar: 0, endBar: 4 }, 2.9, 16),
    ).toEqual({ startBar: 0, endBar: 2 });
    expect(
      applyAudioGenerationBarCount({ startBar: 0, endBar: 4 }, Number.NaN, 16),
    ).toEqual({ startBar: 0, endBar: 1 });
    expect(
      applyAudioGenerationBarCount({ startBar: 0, endBar: 4 }, Number.POSITIVE_INFINITY, 16),
    ).toEqual({ startBar: 0, endBar: 1 });
  });

  it("supports every preset length without exceeding the project", () => {
    for (const barCount of AUDIO_GENERATION_BAR_PRESETS) {
      expect(
        applyAudioGenerationBarCount({ startBar: 0, endBar: 4 }, barCount, 16),
      ).toEqual({ startBar: 0, endBar: barCount });
    }
  });
});

describe("resizeAudioGenerationRangeStart", () => {
  const range = { startBar: 4, endBar: 8 };

  it("snaps the pointer to the nearest whole bar and preserves endBar", () => {
    expect(resizeAudioGenerationRangeStart(range, 18, 4, 32)).toEqual({
      startBar: 5,
      endBar: 8,
    });
  });

  it("clamps the start to the valid range", () => {
    expect(resizeAudioGenerationRangeStart(range, -8, 4, 32)).toEqual({
      startBar: 0,
      endBar: 8,
    });
    expect(resizeAudioGenerationRangeStart(range, 40, 4, 32)).toEqual({
      startBar: 7,
      endBar: 8,
    });
  });

  it("returns the existing range for non-finite pointer beats", () => {
    expect(
      resizeAudioGenerationRangeStart(range, Number.NaN, 4, 32),
    ).toEqual(range);
    expect(
      resizeAudioGenerationRangeStart(range, Number.POSITIVE_INFINITY, 4, 32),
    ).toEqual(range);
    expect(
      resizeAudioGenerationRangeStart(range, Number.NEGATIVE_INFINITY, 4, 32),
    ).toEqual(range);
  });
});

describe("resizeAudioGenerationRangeEnd", () => {
  const range = { startBar: 4, endBar: 8 };

  it("snaps the pointer to the nearest whole bar and preserves startBar", () => {
    expect(resizeAudioGenerationRangeEnd(range, 22, 4, 32)).toEqual({
      startBar: 4,
      endBar: 6,
    });
  });

  it("clamps the end to the valid range", () => {
    expect(resizeAudioGenerationRangeEnd(range, 4, 4, 32)).toEqual({
      startBar: 4,
      endBar: 5,
    });
    expect(resizeAudioGenerationRangeEnd(range, 200, 4, 12)).toEqual({
      startBar: 4,
      endBar: 12,
    });
  });

  it("returns the existing range for non-finite pointer beats", () => {
    expect(resizeAudioGenerationRangeEnd(range, Number.NaN, 4, 32)).toEqual(
      range,
    );
    expect(
      resizeAudioGenerationRangeEnd(range, Number.POSITIVE_INFINITY, 4, 32),
    ).toEqual(range);
    expect(
      resizeAudioGenerationRangeEnd(range, Number.NEGATIVE_INFINITY, 4, 32),
    ).toEqual(range);
  });
});
