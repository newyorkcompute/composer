import { describe, expect, it, vi } from "vitest";
import { computePeakNormalization, drawWaveform, OUTLINE_PX, PEAK_FILL_RATIO } from "./waveform-draw";

/** Records the outline that is filled. */
function createContext() {
  const outline: [x: number, y: number][] = [];
  const addPoint = vi.fn((x: number, y: number) => void outline.push([x, y]));
  const ctx = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: addPoint,
    lineTo: addPoint,
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    createLinearGradient: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, outline };
}

function drawPeaks(peaks: Float32Array, height = 32) {
  const { ctx, outline } = createContext();
  drawWaveform(ctx, peaks, 100, height, 0, 0, 4, 0, 100, 100, 0, computePeakNormalization(peaks));
  return { ctx, outline, ys: outline.map(([, y]) => y) };
}

describe("computePeakNormalization", () => {
  it("returns 1 for silent peaks", () => {
    const peaks = new Float32Array([0, 0, 0, 0]);
    expect(computePeakNormalization(peaks)).toBe(1);
  });
});

describe("drawWaveform", () => {
  const height = 32;
  const centerY = height / 2;
  const fullHeight = centerY * PEAK_FILL_RATIO;

  it("clears the canvas and draws nothing when there are no peaks", () => {
    const { ctx } = drawPeaks(new Float32Array());
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 100, 32);
    expect(ctx.fill).not.toHaveBeenCalled();
  });

  it("slopes from peak to peak when they are wider than a pixel", () => {
    const { outline } = drawPeaks(new Float32Array([-1, 1, -0.5, 0.5]));
    const top = outline.filter(([, y]) => y < centerY).map(([x]) => x);
    expect(top).toEqual([0, 25, 75, 100]);
  });

  it("draws how far the audio goes up and down, not a mirror image", () => {
    const { ys } = drawPeaks(new Float32Array([-1, 0.25]), height);
    expect(Math.min(...ys)).toBeCloseTo(centerY - fullHeight * 0.25 - OUTLINE_PX);
    expect(Math.max(...ys)).toBeCloseTo(centerY + fullHeight + OUTLINE_PX);
  });

  it("draws silence as a thin line", () => {
    const { ys } = drawPeaks(new Float32Array(8), height);
    expect(Math.max(...ys) - Math.min(...ys)).toBe(OUTLINE_PX * 2);
  });

  it("fills the height however quiet the audio is", () => {
    for (const level of [0.1, 0.9]) {
      const { ys } = drawPeaks(new Float32Array([-level, level]), height);
      expect(Math.min(...ys)).toBeCloseTo(centerY - fullHeight - OUTLINE_PX);
    }
  });
});
