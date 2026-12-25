import { describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "./demo";
import {
  canApplyPreview,
  commitPreviewWhenAllowed,
  preflightCommitOnlySectionPatches,
} from "./preview-apply";
import { createInitialStore, projectReducer, resolveProject } from "./store";
import type { ProjectPatch, StoreAction } from "./types";

describe("preview apply preflight", () => {
  const clipPatch = {
    type: "addMidiClip" as const,
    trackId: "trk-drums",
    clip: {
      id: "clip-plan",
      trackId: "trk-drums",
      name: "Plan Clip",
      startBeat: 0,
      durationBeats: 16,
      locked: false,
      notes: [],
    },
  };

  const sectionPatch: ProjectPatch = {
    type: "addSection",
    section: {
      id: "sec-plan",
      name: "Verse",
      startBar: 0,
      endBar: 8,
    },
  };

  it("preflights commit-only section patches against committed state", () => {
    const emptySections = { ...DEMO_PROJECT, sections: [] };
    expect(
      preflightCommitOnlySectionPatches(emptySections, [sectionPatch]),
    ).toBe(true);

    expect(
      preflightCommitOnlySectionPatches(DEMO_PROJECT, [sectionPatch]),
    ).toBe(false);
  });

  it("applies sections that sit in the bars a take adds", () => {
    let state = createInitialStore({ ...DEMO_PROJECT, sections: [], lengthBars: 4 });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-plan",
            name: "Plan",
            patches: [{ type: "extendProject", lengthBars: 8 }, clipPatch],
            commitOnlyPatches: [sectionPatch],
          },
        ],
        activeTakeId: "take-plan",
      },
    });

    expect(canApplyPreview(state)).toBe(true);
    state = projectReducer(state, { type: "APPLY_PREVIEW" });
    expect(state.committed).toMatchObject({ lengthBars: 8, sections: [{ name: "Verse" }] });
  });

  it("refuses apply when commit-only section patches conflict, leaving preview intact", () => {
    let state = createInitialStore({ ...DEMO_PROJECT, sections: [] });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-plan",
            name: "Plan",
            patches: [clipPatch],
            commitOnlyPatches: [sectionPatch],
          },
        ],
        activeTakeId: "take-plan",
      },
    });

    state = projectReducer(state, {
      type: "ADD_SECTION",
      section: {
        id: "sec-existing",
        name: "Existing",
        startBar: 0,
        endBar: 4,
      },
    });

    const committedBefore = state.committed;
    const previewBefore = state.preview;
    const pastBefore = state.past;
    const revisionBefore = state.contentRevision;

    expect(canApplyPreview(state)).toBe(false);
    state = projectReducer(state, { type: "APPLY_PREVIEW" });

    expect(state.committed).toEqual(committedBefore);
    expect(state.preview).toEqual(previewBefore);
    expect(state.past).toEqual(pastBefore);
    expect(state.contentRevision).toBe(revisionBefore);
    expect(
      resolveProject(state).tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")
        ?.clips,
    ).toHaveLength(2);
    expect(
      state.committed.tracks.find((t) => t.id === "trk-drums" && t.kind === "midi")?.clips,
    ).toHaveLength(1);
  });

  it("does not run onAllowed side effects when preflight fails", () => {
    const state = createInitialStore();
    const onAllowed = vi.fn();
    const dispatch = vi.fn<(action: StoreAction) => void>();

    const committed = commitPreviewWhenAllowed(state, dispatch, onAllowed);

    expect(committed).toBe(false);
    expect(onAllowed).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("runs onCommitted after dispatch when preflight passes", () => {
    let state = createInitialStore({ ...DEMO_PROJECT, sections: [] });
    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-plan",
            name: "Plan",
            patches: [clipPatch],
            commitOnlyPatches: [sectionPatch],
          },
        ],
        activeTakeId: "take-plan",
      },
    });

    const order: string[] = [];
    const onCommitted = vi.fn(() => {
      order.push("onCommitted");
    });
    const dispatch = vi.fn((_action: StoreAction) => {
      order.push("dispatch");
    });

    expect(commitPreviewWhenAllowed(state, dispatch, onCommitted)).toBe(true);
    expect(order).toEqual(["dispatch", "onCommitted"]);
  });
});
