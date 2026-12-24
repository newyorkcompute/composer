import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { barFromLaneClientX, resolveSectionReorderTargetIndex } from "./section-pointer";

describe("section pointer positions", () => {
  it("resolves reorder drop index from lane pointer position", () => {
  const laneLeft = 100;
  const pixelsPerBeat = 24;
  const beatsPerBar = 4;
  // Intro (bars 0–8) at bar 2 → index 0
  expect(
    resolveSectionReorderTargetIndex(
      DEMO_PROJECT,
      laneLeft + 2 * beatsPerBar * pixelsPerBeat,
      laneLeft,
      pixelsPerBeat,
      beatsPerBar,
    ),
  ).toBe(0);
  // Left half of drop1 (bars 8–24) at bar 12 → index 1 (insert before drop1)
  expect(
    resolveSectionReorderTargetIndex(
      DEMO_PROJECT,
      laneLeft + 12 * beatsPerBar * pixelsPerBeat,
      laneLeft,
      pixelsPerBeat,
      beatsPerBar,
    ),
  ).toBe(1);
  // At drop1 midpoint (bar 16) the pointer is in the right half → index 2 (insert after drop1)
  expect(
    resolveSectionReorderTargetIndex(
      DEMO_PROJECT,
      laneLeft + 16 * beatsPerBar * pixelsPerBeat,
      laneLeft,
      pixelsPerBeat,
      beatsPerBar,
    ),
  ).toBe(2);
  });

  it("converts lane client X to the clicked bar", () => {
    expect(barFromLaneClientX(96, 0, 4, 24, 48)).toBe(1);
    expect(barFromLaneClientX(0, 0, 4, 24, 48)).toBe(0);
  });
});
