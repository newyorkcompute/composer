import { describe, expect, it } from "vitest";
import {
  buildPlanSectionPatches,
  buildPlanSectionPatchesFromStore,
} from "./plan-section-patches";
import { createInitialStore } from "@composer/song/store";
import { DEMO_PROJECT } from "@composer/song/demo";
import type { Project, ProjectStore } from "@composer/song/types";

const MS_PER_BAR = (4 * 60_000) / 128;

function chunk(text: string, durationMs: number) {
  return { text, durationMs };
}

describe("buildPlanSectionPatches", () => {
  it("builds adjacent sections for a normal plan", () => {
    const emptyProject: Project = { ...DEMO_PROJECT, sections: [] };
    const result = buildPlanSectionPatches(
      emptyProject,
      [
        chunk("[Intro] sparse", MS_PER_BAR * 8),
        chunk("[Drop] heavy", MS_PER_BAR * 16),
      ],
      0,
      MS_PER_BAR,
    );

    expect(result.accepted).toEqual(["Intro", "Drop"]);
    expect(result.skipped).toEqual([]);
    expect(result.patches).toHaveLength(2);
    expect(result.patches[0]).toMatchObject({
      type: "addSection",
      section: { name: "Intro", startBar: 0, endBar: 8 },
    });
    expect(result.patches[1]).toMatchObject({
      type: "addSection",
      section: { name: "Drop", startBar: 8, endBar: 24 },
    });
  });

  it("skips overlapping and duplicate-start sections with reasons", () => {
    const result = buildPlanSectionPatches(
      DEMO_PROJECT,
      [
        chunk("[Intro] again", MS_PER_BAR * 4),
        chunk("[Bridge] new", MS_PER_BAR * 8),
        chunk("[Drop] clash", MS_PER_BAR * 8),
      ],
      0,
      MS_PER_BAR,
    );

    expect(result.accepted).toEqual([]);
    expect(result.skipped).toEqual([
      { name: "Intro", reason: "duplicate-start" },
      { name: "Bridge", reason: "overlap" },
      { name: "Drop", reason: "overlap" },
    ]);
    expect(result.patches).toEqual([]);
  });

  it("keeps later sections on the music when chunks are not whole bars", () => {
    const { patches } = buildPlanSectionPatches(
      { ...DEMO_PROJECT, sections: [] },
      ["A", "B", "C", "D", "E"].map((name) => chunk(`[${name}]`, MS_PER_BAR * 2.4)),
      0,
      MS_PER_BAR,
    );
    expect(patches.map((patch) => patch.type === "addSection" && patch.section.endBar)).toEqual([
      2, 5, 7, 10, 12,
    ]);
  });

  it("does not create zero-length sections at project end", () => {
    const result = buildPlanSectionPatches(
      DEMO_PROJECT,
      [chunk("[Outro] tail", MS_PER_BAR * 4)],
      DEMO_PROJECT.lengthBars,
      MS_PER_BAR,
    );

    expect(result.accepted).toEqual([]);
    expect(result.skipped).toEqual([{ name: "Outro", reason: "past-project-end" }]);
    expect(result.patches).toEqual([]);
  });

  it("clamps the final section to project bounds without zero-length tails", () => {
    const emptyProject: Project = { ...DEMO_PROJECT, sections: [], lengthBars: 20 };
    const result = buildPlanSectionPatches(
      emptyProject,
      [
        chunk("[A] one", MS_PER_BAR * 12),
        chunk("[B] two", MS_PER_BAR * 12),
      ],
      0,
      MS_PER_BAR,
    );

    expect(result.accepted).toEqual(["A", "B"]);
    expect(result.patches[0]).toMatchObject({
      section: { startBar: 0, endBar: 12 },
    });
    expect(result.patches[1]).toMatchObject({
      section: { startBar: 12, endBar: 20 },
    });
  });

  it("accounts for pending commit-only section patches", () => {
    const emptyProject: Project = { ...DEMO_PROJECT, sections: [] };
    const pending = [
      {
        type: "addSection" as const,
        section: {
          id: "sec-pending",
          name: "Pending",
          startBar: 0,
          endBar: 8,
        },
      },
    ];
    const result = buildPlanSectionPatches(
      emptyProject,
      [chunk("[Overlap] clash", MS_PER_BAR * 4)],
      0,
      MS_PER_BAR,
      pending,
    );

    expect(result.accepted).toEqual([]);
    expect(result.skipped).toEqual([{ name: "Overlap", reason: "duplicate-start" }]);
  });

  it("reports every chunk beyond project end", () => {
    const emptyProject: Project = { ...DEMO_PROJECT, sections: [], lengthBars: 8 };
    const result = buildPlanSectionPatches(
      emptyProject,
      [
        chunk("[A] fit", MS_PER_BAR * 8),
        chunk("[B] past", MS_PER_BAR * 4),
        chunk("[C] past", MS_PER_BAR * 4),
      ],
      0,
      MS_PER_BAR,
    );

    expect(result.accepted).toEqual(["A"]);
    expect(result.skipped).toEqual([
      { name: "B", reason: "past-project-end" },
      { name: "C", reason: "past-project-end" },
    ]);
  });

  it("builds from fresh store state including active take commit-only patches", () => {
    const emptyProject: Project = { ...DEMO_PROJECT, sections: [] };
    let store: ProjectStore = createInitialStore(emptyProject);
    store = {
      ...store,
      preview: {
        takes: [
          {
            id: "take-active",
            name: "Active",
            patches: [],
            commitOnlyPatches: [
              {
                type: "addSection",
                section: {
                  id: "sec-pending",
                  name: "Pending",
                  startBar: 0,
                  endBar: 8,
                },
              },
            ],
          },
        ],
        activeTakeId: "take-active",
      },
    };

    const staleResult = buildPlanSectionPatches(
      emptyProject,
      [chunk("[Intro]", MS_PER_BAR * 4)],
      0,
      MS_PER_BAR,
      [],
    );
    expect(staleResult.accepted).toEqual(["Intro"]);

    const freshResult = buildPlanSectionPatchesFromStore(
      store,
      [chunk("[Intro]", MS_PER_BAR * 4)],
      0,
      MS_PER_BAR,
      true,
    );
    expect(freshResult.accepted).toEqual([]);
    expect(freshResult.skipped).toEqual([{ name: "Intro", reason: "duplicate-start" }]);
  });
});
