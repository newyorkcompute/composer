import { describe, expect, it } from "vitest";
import {
  resizeAudioGenerationRangeEnd,
  resizeAudioGenerationRangeStart,
} from "./audio-generation-range";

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
