import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import {
  barFromBeat,
  clampSectionBounds,
  moveSectionBounds,
  resizeSectionBounds,
  sectionAtBar,
  splitSectionAtBar,
} from "./section-edit";

describe("section-edit helpers", () => {
  it("converts beats to clamped whole bars", () => {
    expect(barFromBeat(9.9, 4, 48)).toBe(2);
    expect(barFromBeat(-2, 4, 48)).toBe(0);
    expect(barFromBeat(999, 4, 48)).toBe(48);
  });

  it("finds only splittable bars inside a section", () => {
    expect(sectionAtBar(DEMO_PROJECT.sections, 12)?.id).toBe("sec-drop1");
    expect(sectionAtBar(DEMO_PROJECT.sections, 8)).toBeUndefined();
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

  it("splits a section and selects the new right-hand section", () => {
    const next = splitSectionAtBar(DEMO_PROJECT, "sec-drop1", 12, {
      id: "section-new",
      name: "Build",
      color: "#66c800",
    });

    expect(next?.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["sec-drop1", 8, 12]);
    expect(next?.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["section-new", 12, 24]);
    expect(next?.selection.barRange).toEqual({ startBar: 12, endBar: 24 });
  });
});
