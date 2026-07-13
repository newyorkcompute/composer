import { describe, expect, it, vi } from "vitest";
import { computePeakNormalization, drawWaveform } from "./waveform-draw";

describe("computePeakNormalization", () => {
  it("scales by the largest absolute min/max sample", () => {
    const peaks = new Float32Array([-0.25, 0.5, -1, 0.75]);
    expect(computePeakNormalization(peaks)).toBe(1);
  });

  it("returns 1 for silent peaks", () => {
    const peaks = new Float32Array([0, 0, 0, 0]);
    expect(computePeakNormalization(peaks)).toBe(1);
  });
});

describe("drawWaveform", () => {
  it("clears the canvas and skips waveform fill when peaks are empty", () => {
    const fillRect = vi.fn();
    const clearRect = vi.fn();
    const ctx = {
      clearRect,
      fillRect,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      fillStyle: "",
      createLinearGradient: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    drawWaveform(ctx, new Float32Array(), 120, 32, 1, 0, 0, 4, 0, 0, 120, 0);

    expect(clearRect).toHaveBeenCalledWith(0, 0, 120, 32);
    expect(fillRect).not.toHaveBeenCalled();
  });

  it("uses a filled path for dense peak sets", () => {
    const fill = vi.fn();
    const ctx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill,
      fillStyle: "",
      createLinearGradient: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    const peaks = new Float32Array(600);
    for (let peakIndex = 0; peakIndex < 300; peakIndex += 1) {
      peaks[peakIndex * 2] = -0.5;
      peaks[peakIndex * 2 + 1] = 0.5;
    }

    drawWaveform(ctx, peaks, 100, 32, 1, 0, 0, 4, 0, 100, 100, 0);

    expect(fill).toHaveBeenCalled();
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });
});
