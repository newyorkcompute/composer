import { describe, expect, it } from "vitest";

import { placeNewWindow } from "./window-placement";

/** A 14-inch MacBook without its menu bar and Dock, where the default window only just fits. */
const LAPTOP = { x: 0, y: 33, width: 1298, height: 860 };

function openWindows(count: number, workArea: typeof LAPTOP) {
  const windows = [{ x: 18, y: 51, width: 1280, height: 800 }];
  while (windows.length < count) {
    windows.push(placeNewWindow(windows[windows.length - 1], workArea, windows));
  }
  return windows;
}

describe("a new window", () => {
  it("sits below and right of the one in front, at the same size", () => {
    const front = { x: 100, y: 100, width: 1280, height: 800 };
    const workArea = { x: 0, y: 0, width: 2560, height: 1400 };
    expect(placeNewWindow(front, workArea, [front])).toEqual({ ...front, x: 128, y: 128 });
  });

  it("never hides another one, and stays on the screen, on a small laptop", () => {
    const windows = openWindows(6, LAPTOP);
    expect(new Set(windows.map(({ x, y }) => `${x},${y}`)).size).toBe(6);
    for (const { x, y, width, height } of windows) {
      expect(x + width).toBeLessThanOrEqual(LAPTOP.x + LAPTOP.width);
      expect(y + height).toBeLessThanOrEqual(LAPTOP.y + LAPTOP.height);
      expect(width).toBeGreaterThanOrEqual(960);
      expect(height).toBeGreaterThanOrEqual(600);
    }
  });

  it("starts over from the corner of its own screen when there is no more room", () => {
    const workArea = { x: 1920, y: 25, width: 1280, height: 720 };
    const front = { x: 2230, y: 130, width: 960, height: 600 };
    expect(placeNewWindow(front, workArea, [front])).toMatchObject({ x: 1920, y: 25 });
    const corner = { x: 1920, y: 25 };
    expect(placeNewWindow(front, workArea, [front, corner])).toMatchObject({ x: 1948, y: 53 });
  });

  it("finds the last free spot after starting over", () => {
    const workArea = { x: 0, y: 0, width: 1024, height: 664 };
    const front = { x: 10, y: 10, width: 960, height: 600 };
    expect(placeNewWindow(front, workArea, [front, { x: 28, y: 28 }])).toMatchObject({ x: 56, y: 56 });
  });

  it("goes to the corner when the one in front hangs off the left of the screen", () => {
    const workArea = { x: 0, y: 0, width: 1280, height: 860 };
    const front = { x: -100, y: 100, width: 1280, height: 800 };
    expect(placeNewWindow(front, workArea, [front])).toMatchObject({ x: 0, y: 0 });
  });

  it("still opens when every spot is taken", () => {
    const workArea = { x: 0, y: 0, width: 960, height: 600 };
    const front = { x: 0, y: 0, width: 960, height: 600 };
    expect(placeNewWindow(front, workArea, [front, front])).toEqual(front);
  });
});
