import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import type { Bar, Section } from "./types";
import { PALETTE } from "./palette";
import {
  barFromBeat,
  barRangesEqual,
  clampSectionBounds,
  defaultSectionInsertionName,
  moveSectionBounds,
  planSectionInsertion,
  resizeSectionBounds,
  sectionAtBar,
  sectionMatchingBarRange,
  sectionDropBar,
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

  it("numbers new sections upward and never repeats a name", () => {
    const named = (...names: string[]): Section[] =>
      names.map((name, index) => ({
        id: name,
        name,
        startBar: index * 8,
        endBar: (index + 1) * 8,
        color: PALETTE.amber,
      }));
    const split = (sectionId: string, ...names: string[]) =>
      defaultSectionInsertionName(named(...names), { kind: "split", sectionId, bar: 4 });
    const add = (...names: string[]) =>
      defaultSectionInsertionName(named(...names), { kind: "add", startBar: 40, endBar: 48 });

    expect(split("Chorus", "Chorus")).toBe("Chorus 2");
    expect(split("Chorus 2", "Chorus", "Chorus 2")).toBe("Chorus 3");
    expect(split("Chorus", "Chorus", "chorus 2")).toBe("Chorus 3");
    expect(split("Section 1", "Section 1")).toBe("Section 2");
    expect(split("Section 1", "Section 1", "Section 2")).toBe("Section 3");
    expect(split("Summer 1999", "Summer 1999")).toBe("Summer 1999 2");
    expect(add()).toBe("Section 1");
    expect(add("Intro")).toBe("Section 2");
    expect(add("Intro", "Section 3")).toBe("Section 4");
  });

  it("matches sections by exact bar range", () => {
    expect(
      sectionMatchingBarRange(DEMO_PROJECT.sections, { startBar: 8, endBar: 24 }),
    ).toMatchObject({ id: "sec-drop1" });
    expect(sectionMatchingBarRange(DEMO_PROJECT.sections, { startBar: 8, endBar: 20 }))
      .toBeUndefined();
    expect(sectionMatchingBarRange(DEMO_PROJECT.sections, null)).toBeUndefined();
  });

  it("compares bar ranges, and takes no range as equal only to no range", () => {
    const range = { startBar: 8, endBar: 16 };
    expect(barRangesEqual(range, { ...range })).toBe(true);
    expect(barRangesEqual(range, { startBar: 8, endBar: 20 })).toBe(false);
    expect(barRangesEqual(null, null)).toBe(true);
    expect(barRangesEqual(range, null)).toBe(false);
    expect(barRangesEqual(null, range)).toBe(false);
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
      color: PALETTE.teal,
    });

    expect(next?.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["sec-drop1", 8, 12]);
    expect(next?.sections.map((section) => [section.id, section.startBar, section.endBar]))
      .toContainEqual(["section-new", 12, 24]);
    expect(next?.selection.barRange).toEqual({ startBar: 12, endBar: 24 });
  });
});

describe("sectionDropBar", () => {
  const section = (id: string, startBar: number) => ({ id, name: id, startBar, endBar: startBar + 8 });
  const sections = [section("a", 0), section("b", 8), section("c", 16), section("d", 32)];
  const drop = (index: number, position: number) =>
    sectionDropBar({ sections, lengthBars: 48 }, sections[index]!, position);

  it("goes to the nearer end of the section under the pointer", () => {
    expect(drop(0, 13)).toBe(16);
    expect(drop(0, 18)).toBe(16);
    expect(drop(2, 11)).toBe(8);
    expect(drop(3, 1)).toBe(0);
  });

  it("goes to any bar line where there is no section", () => {
    expect(drop(0, 26.6)).toBe(27);
    expect(drop(0, 60)).toBe(48);
  });

  it("stays put on itself and beside itself", () => {
    expect(drop(1, 14)).toBeNull();
    expect(drop(1, 7)).toBeNull();
    expect(drop(1, 17)).toBeNull();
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
});
