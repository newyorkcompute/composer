import { describe, expect, it } from "vitest";

import { cameraAt, dragAt, FILM_SECONDS, FILM_STEPS, pictureAt, rangeAt, STILL } from "./welcome-film";

const SIZE = { width: 780, height: 352 };

describe("the welcome film", () => {
  it("builds the song in three steps", () => {
    expect(pictureAt(0)).toMatchObject({ step: 0, chat: { kind: "empty" }, hasParts: false });
    expect(pictureAt(2.5).chat).toEqual({ kind: "typing", text: "Add bass, drums " });
    expect(pictureAt(3.5)).toMatchObject({ step: 1, chat: { kind: "composing" }, hasParts: false });
    expect(pictureAt(4)).toMatchObject({ chat: { kind: "answered" }, hasParts: true, isChanged: false });
    expect(pictureAt(8)).toMatchObject({ step: 2, hasParts: true, isChanged: true });
  });

  it("shows each step in its still picture, and the whole song in the last", () => {
    expect(FILM_STEPS.map(({ still }) => pictureAt(still).step)).toEqual([0, 1, 2]);
    expect(pictureAt(STILL)).toMatchObject({ hasParts: true, isChanged: true, isEnding: false });
    expect(rangeAt(STILL)).toBe(1);
    expect(dragAt(STILL)).toBeNull();
  });

  it("ends where it starts, so that it loops without a jump", () => {
    expect(cameraAt(FILM_SECONDS, SIZE)).toEqual(cameraAt(0, SIZE));
  });

  it("never looks past an edge of the picture", () => {
    for (let time = 0; time < FILM_SECONDS; time += 0.05) {
      const { x, y, zoom } = cameraAt(time, SIZE);
      expect(Math.max(x, y)).toBeLessThanOrEqual(0);
      expect(x + SIZE.width * zoom).toBeGreaterThanOrEqual(SIZE.width - 0.001);
      expect(y + SIZE.height * zoom).toBeGreaterThanOrEqual(SIZE.height - 0.001);
    }
  });
});
