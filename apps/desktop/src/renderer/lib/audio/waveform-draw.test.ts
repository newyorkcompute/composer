import { describe, expect, it, vi } from "vitest";
import { computePeakNormalization, drawWaveform, PEAK_FILL_RATIO } from "./waveform-draw";

function symmetricBarBounds(
  height: number,
  min: number,
  max: number,
): { top: number; bottom: number } {
  const centerY = height / 2;
  const halfHeight = (height / 2) * PEAK_FILL_RATIO;
  const normalize = computePeakNormalization(new Float32Array([min, max]));
  const amplitudeScale = halfHeight * normalize;
  const amplitude = Math.max(Math.abs(min), Math.abs(max));
  return {
    top: centerY - amplitude * amplitudeScale,
    bottom: centerY + amplitude * amplitudeScale,
  };
}

function createSparseBarContext() {
  const fillRect = vi.fn();
  const ctx = {
    clearRect: vi.fn(),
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
  return { ctx, fillRect };
}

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

    drawWaveform(ctx, new Float32Array(), 120, 32, 0, 0, 4, 0, 0, 120, 0);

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

    drawWaveform(ctx, peaks, 100, 32, 0, 0, 4, 0, 100, 100, 0);

    expect(fill).toHaveBeenCalled();
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });

  it("renders asymmetric signed peaks symmetrically around center for sparse bars", () => {
    const { ctx, fillRect } = createSparseBarContext();

    const min = -0.8;
    const max = 0.2;
    const height = 32;
    const { top, bottom } = symmetricBarBounds(height, min, max);

    drawWaveform(
      ctx,
      new Float32Array([min, max]),
      100,
      height,
      0,
      0,
      4,
      0,
      100,
      100,
      0,
    );

    expect(fillRect).toHaveBeenCalledTimes(1);
    const [x, actualTop, barWidth, barHeight] = fillRect.mock.calls[0] ?? [];
    expect(x).toBe(0);
    expect(barWidth).toBe(100);
    expect(actualTop).toBeCloseTo(top, 5);
    expect(barHeight).toBeCloseTo(Math.max(1.5, bottom - top), 5);
    expect(actualTop).toBeCloseTo(height / 2 - (bottom - height / 2), 5);
  });

  it("renders asymmetric signed peaks symmetrically around center for dense paths", () => {
    const moveTo = vi.fn();
    const lineTo = vi.fn();
    const ctx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo,
      lineTo,
      closePath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      fillStyle: "",
      createLinearGradient: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    const min = -0.8;
    const max = 0.2;
    const height = 32;
    const centerY = height / 2;
    const { top, bottom } = symmetricBarBounds(height, min, max);

    const peaks = new Float32Array(600);
    for (let peakIndex = 0; peakIndex < 300; peakIndex += 1) {
      peaks[peakIndex * 2] = min;
      peaks[peakIndex * 2 + 1] = max;
    }

    drawWaveform(ctx, peaks, 100, height, 0, 0, 4, 0, 100, 100, 0);

    expect(moveTo).toHaveBeenCalledTimes(1);
    const [, actualTop] = moveTo.mock.calls[0] ?? [];
    expect(actualTop).toBeCloseTo(top, 5);
    expect(actualTop).toBeCloseTo(centerY - (bottom - centerY), 5);

    const lastX = ((300 - 1) / 300) * 100;
    const bottomEdgeCall = lineTo.mock.calls.find(
      ([x, y]) => Math.abs(x - lastX) < 1e-6 && y !== undefined && Math.abs(y - bottom) < 1e-5,
    );
    expect(bottomEdgeCall).toBeDefined();
  });

  it("best-fits peaks to available height regardless of sample magnitude", () => {
    const height = 32;
    const centerY = height / 2;
    const halfHeight = (height / 2) * PEAK_FILL_RATIO;

    const lowPeaks = new Float32Array([-0.1, 0.1]);
    const highPeaks = new Float32Array([-0.9, 0.9]);

    const { ctx: lowCtx, fillRect: lowFillRect } = createSparseBarContext();
    const { ctx: highCtx, fillRect: highFillRect } = createSparseBarContext();

    drawWaveform(lowCtx, lowPeaks, 100, height, 0, 0, 4, 0, 100, 100, 0);
    drawWaveform(highCtx, highPeaks, 100, height, 0, 0, 4, 0, 100, 100, 0);

    const [, lowTop, , lowHeight] = lowFillRect.mock.calls[0] ?? [];
    const [, highTop, , highHeight] = highFillRect.mock.calls[0] ?? [];

    expect(lowTop).toBeCloseTo(centerY - halfHeight, 5);
    expect(lowHeight).toBeCloseTo(halfHeight * 2, 5);
    expect(highTop).toBeCloseTo(centerY - halfHeight, 5);
    expect(highHeight).toBeCloseTo(halfHeight * 2, 5);
  });
});
