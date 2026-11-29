import { describe, expect, it } from "vitest";

import { previewPeaksFromChannels } from "./sample-preview-waveform";

describe("previewPeaksFromChannels", () => {
  it("keeps the loudest point in each slice", () => {
    const peaks = previewPeaksFromChannels([new Float32Array([0, 1, 0, -1])], 2);

    expect(Array.from(peaks)).toEqual([0, 1, -1, 0]);
  });

  it("uses the extreme across channels instead of averaging them away", () => {
    const peaks = previewPeaksFromChannels(
      [new Float32Array([0.25]), new Float32Array([-0.75])],
      1,
    );

    expect(Array.from(peaks)).toEqual([-0.75, 0.25]);
  });

  it("returns no peaks for empty audio", () => {
    expect(previewPeaksFromChannels([new Float32Array(0)], 8)).toHaveLength(0);
  });
});
