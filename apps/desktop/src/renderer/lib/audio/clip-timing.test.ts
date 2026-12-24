import { clipTimingSchema } from "@composer/desktop/shared/clip-timing";
import { describe, expect, it } from "vitest";
import {
  addHit,
  clipTimingKey,
  moveHit,
  playedAt,
  recordedAt,
  removeHit,
  resetHit,
  tightenHits,
  untouchedTiming,
} from "./clip-timing";

const grid = { firstLine: 0, step: 0.5 };
const wholeFile = { start: 0, end: 4 };
const loose = untouchedTiming([0.54, 0.97, 1.6, 2], 4);
const places = ({ hits }: typeof loose) => hits.map(({ to }) => Number(to.toFixed(3)));

describe("moving hits", () => {
  it("leaves room for the hits beside the moved one, which stay put", () => {
    expect(places(moveHit(loose, 1, 1.1))).toEqual([0.54, 1.1, 1.6, 2]);
    expect(places(moveHit(loose, 1, 3))).toEqual([0.54, 1.57, 1.6, 2]);
    expect(places(moveHit(loose, 0, -1))).toEqual([0.03, 0.97, 1.6, 2]);
  });

  it("puts a hit back where it was played", () => {
    const moved = moveHit(loose, 1, 1.1);
    expect(resetHit(moved, 1)).toEqual(loose);
    expect(clipTimingKey(moved)).not.toBe("");
    expect(clipTimingKey(loose)).toBe("");
  });

  it("stretches the sound between hits evenly, there and back", () => {
    const moved = moveHit(loose, 3, 3);
    expect(playedAt(3, moved)).toBeCloseTo(3.5);
    expect(recordedAt(3.5, moved)).toBeCloseTo(3);
    expect(playedAt(4, moved)).toBe(4);
  });
});

describe("markers", () => {
  it("marks a moment without moving any sound", () => {
    const moved = moveHit(loose, 3, 3);
    const marked = addHit(moved, 3);
    expect(places(marked)).toEqual([0.54, 0.97, 1.6, 3, 3.5]);
    expect(playedAt(3.4, marked)).toBeCloseTo(playedAt(3.4, moved));
    expect(places(removeHit(marked, 4))).toEqual(places(moved));
  });

  it("does not mark the same hit twice", () => {
    expect(addHit(loose, 0.55)).toBe(loose);
  });
});

describe("tightenHits", () => {
  it("pulls hits toward the grid by the given amount", () => {
    expect(places(tightenHits(loose, 1, grid, wholeFile))).toEqual([0.5, 1, 1.5, 2]);
    const half = tightenHits(loose, 0.5, grid, wholeFile);
    expect(places(half)).toEqual([0.52, 0.985, 1.55, 2]);
    expect(places(tightenHits(half, 0, grid, wholeFile))).toEqual(places(loose));
  });

  it("leaves hits that were placed by hand or are outside the clip", () => {
    const placed = moveHit(loose, 1, 1.1);
    expect(places(tightenHits(placed, 1, grid, { start: 0, end: 1.2 }))).toEqual([
      0.5, 1.1, 1.6, 2,
    ]);
  });

  it("moves a quick pair of hits together", () => {
    const flam = untouchedTiming([1.05, 1.1], 4);
    const [first, second] = places(tightenHits(flam, 1, grid, wholeFile));
    expect(first).toBe(1);
    expect(second! - first!).toBeCloseTo(0.05, 1);
  });

  it("always stays in an order that can be saved", () => {
    const crowded = untouchedTiming([0.9, 0.95, 1, 1.05, 1.1], 4);
    const held = moveHit(crowded, 2, 1.02);
    const tight = tightenHits(held, 1, { firstLine: 0, step: 0.1 }, wholeFile);
    expect(clipTimingSchema.safeParse(tight).success).toBe(true);
    expect(places(tight)[2]).toBe(1.02);
  });
});
