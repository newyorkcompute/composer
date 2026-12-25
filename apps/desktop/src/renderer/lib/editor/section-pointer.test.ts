import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { reorderProjectSections, sortedProjectSections } from "@composer/song/section-edit";
import { barFromLaneClientX, resolveSectionReorderTargetIndex } from "./section-pointer";

describe("section pointer positions", () => {
  const section = (id: string, startBar: number) => ({ id, name: id, startBar, endBar: startBar + 8 });
  const project = {
    ...DEMO_PROJECT,
    lengthBars: 32,
    sections: [section("a", 0), section("b", 8), section("c", 16), section("d", 24)],
  };

  it.each([
    ["a", 6, "abcd"],
    ["a", 14, "bacd"],
    ["a", 21, "bcad"],
    ["b", 14, "abcd"],
    ["c", 11, "acbd"],
    ["d", 1, "dabc"],
    ["a", 31, "bcda"],
  ])("puts section %s dropped at bar %d where the pointer is", (id, bar, expected) => {
    const toIndex = resolveSectionReorderTargetIndex(project, id, 100 + bar * 4 * 24, 100, 24, 4);
    const fromIndex = project.sections.findIndex((item) => item.id === id);
    const sections =
      reorderProjectSections(project, fromIndex, toIndex)?.sections ?? project.sections;
    expect(sortedProjectSections(sections).map((item) => item.id).join("")).toBe(expected);
  });

  it("converts lane client X to the clicked bar", () => {
    expect(barFromLaneClientX(96, 0, 4, 24, 48)).toBe(1);
    expect(barFromLaneClientX(0, 0, 4, 24, 48)).toBe(0);
  });
});
