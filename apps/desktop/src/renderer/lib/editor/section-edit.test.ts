import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import type { Bar, Section } from "@/lib/project/types";
import { PALETTE } from "@/lib/ui/palette";
import {
  barFromBeat,
  barFromLaneClientX,
  clampSectionBounds,
  moveSectionBounds,
  planSectionInsertion,
  resizeSectionBounds,
  SECTION_COLOR_SWATCHES,
  sectionAtBar,
  sectionMatchingBarRange,
  reorderProjectSections,
  resolveSectionReorderTargetIndex,
  sectionReorderDropIndicatorBar,
  splitSectionAtBar,
} from "./section-edit";

describe("section-edit helpers", () => {
  it("picks section swatches from the shared palette", () => {
    expect(SECTION_COLOR_SWATCHES).toEqual([
      PALETTE.blue500,
      PALETTE.blue400,
      PALETTE.green500,
      PALETTE.yellow500,
      PALETTE.red500,
      PALETTE.pink500,
      PALETTE.tan500,
      PALETTE.neutral400,
    ]);
  });

  it("converts beats to clamped whole bars", () => {
    expect(barFromBeat(9.9, 4, 48)).toBe(2);
    expect(barFromBeat(-2, 4, 48)).toBe(0);
    expect(barFromBeat(999, 4, 48)).toBe(48);
  });

  it("finds only splittable bars inside a section", () => {
    expect(sectionAtBar(DEMO_PROJECT.sections, 12)?.id).toBe("sec-drop1");
    expect(sectionAtBar(DEMO_PROJECT.sections, 8)).toBeUndefined();
  });

  it("matches sections by exact bar range", () => {
    expect(
      sectionMatchingBarRange(DEMO_PROJECT.sections, { startBar: 8, endBar: 24 }),
    ).toMatchObject({ id: "sec-drop1" });
    expect(sectionMatchingBarRange(DEMO_PROJECT.sections, { startBar: 8, endBar: 20 }))
      .toBeUndefined();
    expect(sectionMatchingBarRange(DEMO_PROJECT.sections, null)).toBeUndefined();
  });

  it("clamps section bounds to neighbors with a one-bar minimum", () => {
    const bounds = clampSectionBounds(DEMO_PROJECT, "sec-break", {
      startBar: 5,
      endBar: 40,
    });

    expect(bounds).toEqual({ startBar: 24, endBar: 32 });
  });

  it("moves sections without crossing neighboring sections", () => {
    expect(moveSectionBounds(DEMO_PROJECT, "sec-break", -8)).toEqual({
      startBar: 24,
      endBar: 32,
    });
    expect(moveSectionBounds(DEMO_PROJECT, "sec-break", 6)).toEqual({
      startBar: 24,
      endBar: 32,
    });
  });

  it("resizes one edge without overlapping neighbors", () => {
    expect(resizeSectionBounds(DEMO_PROJECT, "sec-drop1", "end", 30)).toEqual({
      startBar: 8,
      endBar: 24,
    });
    expect(resizeSectionBounds(DEMO_PROJECT, "sec-drop1", "start", 0)).toEqual({
      startBar: 8,
      endBar: 24,
    });
    expect(resizeSectionBounds(DEMO_PROJECT, "sec-drop1", "end", 14)).toEqual({
      startBar: 8,
      endBar: 14,
    });
  });

  it("reorders sections while preserving durations and repacking from bar zero", () => {
    const next = reorderProjectSections(DEMO_PROJECT, 0, 2);
    expect(next?.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toEqual([
        ["sec-drop1", 0, 16],
        ["sec-break", 16, 24],
        ["sec-intro", 24, 32],
        ["sec-drop2", 32, 48],
      ]);
    expect(next?.selection.barRange).toEqual({ startBar: 0, endBar: 16 });
  });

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

  it("ignores invalid section reorder indices", () => {
    expect(reorderProjectSections(DEMO_PROJECT, 0, 0)).toBeNull();
    expect(reorderProjectSections(DEMO_PROJECT, -1, 1)).toBeNull();
    expect(reorderProjectSections(DEMO_PROJECT, 0, 99)).toBeNull();
  });

  it("places the section drop indicator in original layout geometry", () => {
    // Move first section right → indicator at end of target slot section
    expect(sectionReorderDropIndicatorBar(DEMO_PROJECT.sections, 0, 2)).toBe(
      DEMO_PROJECT.sections.find((section) => section.id === "sec-break")!.endBar,
    );
    // Move last-ish section left → indicator at start of target slot section
    expect(sectionReorderDropIndicatorBar(DEMO_PROJECT.sections, 2, 0)).toBe(
      DEMO_PROJECT.sections.find((section) => section.id === "sec-intro")!.startBar,
    );
    expect(sectionReorderDropIndicatorBar(DEMO_PROJECT.sections, 1, 1)).toBeNull();
  });

  it("splits a section and selects the new right-hand section", () => {
    const next = splitSectionAtBar(DEMO_PROJECT, "sec-drop1", 12, {
      id: "section-new",
      name: "Build",
      color: PALETTE.green500,
    });

    expect(next?.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["sec-drop1", 8, 12]);
    expect(next?.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["section-new", 12, 24]);
    expect(next?.selection.barRange).toEqual({ startBar: 12, endBar: 24 });
  });
});

describe("planSectionInsertion", () => {
  const emptySections: readonly Section[] = [];
  const lengthBars = 48 as Bar;

  it("plans a split when the marker is strictly inside a section", () => {
    expect(planSectionInsertion(DEMO_PROJECT.sections, lengthBars, 12)).toEqual({
      kind: "split",
      sectionId: "sec-drop1",
      bar: 12,
    });
  });

  it("plans an add from a nonzero marker on an empty project", () => {
    expect(planSectionInsertion(emptySections, lengthBars, 8)).toEqual({
      kind: "add",
      startBar: 8,
      endBar: 48,
    });
  });

  it("plans an add that fills a gap before the next section", () => {
    const sections: readonly Section[] = [
      { id: "sec-a", name: "A", startBar: 0, endBar: 8 },
      { id: "sec-b", name: "B", startBar: 16, endBar: 24 },
    ];

    expect(planSectionInsertion(sections, lengthBars, 10)).toEqual({
      kind: "add",
      startBar: 10,
      endBar: 16,
    });
  });

  it("rejects when a section already starts at the requested bar", () => {
    expect(planSectionInsertion(DEMO_PROJECT.sections, lengthBars, 8)).toBeNull();
    expect(planSectionInsertion(DEMO_PROJECT.sections, lengthBars, 0)).toBeNull();
  });

  it("rejects at project end or when there is no positive room", () => {
    expect(planSectionInsertion(DEMO_PROJECT.sections, lengthBars, 48)).toBeNull();
    expect(planSectionInsertion(emptySections, 8 as Bar, 8)).toBeNull();
  });

  it("converts lane client X to the clicked bar", () => {
    expect(barFromLaneClientX(96, 0, 4, 24, 48)).toBe(1);
    expect(barFromLaneClientX(0, 0, 4, 24, 48)).toBe(0);
  });
});
