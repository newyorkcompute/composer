import { describe, expect, it } from "vitest";
import {
  buildPlanSectionPatches,
  buildPlanSectionPatchesFromStore,
  buildTimedSectionPatches,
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

  it("adds sections in the bars that the plan's audio will add", () => {
    const store = createInitialStore({ ...DEMO_PROJECT, sections: [], lengthBars: 8 });
    const result = buildPlanSectionPatchesFromStore(
      store,
      [chunk("[A] fit", MS_PER_BAR * 8), chunk("[B] past", MS_PER_BAR * 4)],
      0,
      MS_PER_BAR,
      true,
      12,
    );

    expect(result.skipped).toEqual([]);
    expect(result.patches[1]).toMatchObject({ section: { startBar: 8, endBar: 12 } });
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
      4,
    );
    expect(freshResult.accepted).toEqual([]);
    expect(freshResult.skipped).toEqual([{ name: "Intro", reason: "duplicate-start" }]);
  });
});

describe("buildTimedSectionPatches", () => {
  const added = (
    project: Project,
    sections: Parameters<typeof buildTimedSectionPatches>[1],
    startBar = 0,
    endBar = startBar + 40,
  ) =>
    buildTimedSectionPatches(createInitialStore(project), sections, {
      startBar,
      endBar,
      msPerBar: 2_000,
    }).patches.map((patch) =>
      patch.type === "addSection"
        ? [patch.section.name, patch.section.startBar, patch.section.endBar]
        : patch,
    );
  const empty: Project = { ...DEMO_PROJECT, sections: [], lengthBars: 8 };

  it("puts sections on the nearest bars, also past the old end of the song", () => {
    const sections = [
      { name: "Intro", startMs: 0, endMs: 9_800 },
      { name: "Verse", startMs: 9_800, endMs: 40_900 },
      { name: "Chorus", startMs: 40_900 },
      { name: "Outro", startMs: 70_300 },
    ];
    expect(added(empty, sections, 4)).toEqual([
      ["Intro", 4, 9],
      ["Verse", 9, 24],
      ["Chorus", 24, 39],
      ["Outro", 39, 44],
    ]);
  });

  it("leaves out sections too short for a bar or after the end of the audio", () => {
    const sections = [
      { name: "Pickup", startMs: 0, endMs: 700 },
      { name: "Verse", startMs: 700 },
      { name: "Outro", startMs: 90_000 },
    ];
    expect(added(empty, sections)).toEqual([["Verse", 0, 40]]);
  });

  it("keeps the sections the song has", () => {
    const own = { id: "mine", name: "Mine", startBar: 0, endBar: 6 };
    const sections = [
      { name: "Verse", startMs: 0 },
      { name: "Chorus", startMs: 20_000 },
    ];
    expect(added({ ...empty, sections: [own] }, sections)).toEqual([["Chorus", 10, 40]]);
  });
});
