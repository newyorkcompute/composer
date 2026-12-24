import { describe, expect, it } from "vitest";

import { applyProjectDirtyState } from "./project-dirty-state";
import type { MainAppState } from "./types";
import { parseProjectDirtyState } from "./ipc-utils";

function createAppState(overrides: Partial<MainAppState> = {}): MainAppState {
  return {
    projectContentDirty: false,
    previewActive: false,
    previewActiveSuppressed: false,
    dirtyProjectGeneration: 3,
    dirtySequence: 5,
    forceClose: false,
    quitting: false,
    menuCanUndo: false,
    menuCanRedo: false,
    ...overrides,
  };
}

describe("parseProjectDirtyState", () => {
  it("requires generation and monotonic sequence", () => {
    expect(
      parseProjectDirtyState({
        contentDirty: true,
        previewActive: false,
        projectGeneration: 2,
        sequence: 1,
      }),
    ).toEqual({
      contentDirty: true,
      previewActive: false,
      projectGeneration: 2,
      sequence: 1,
    });
    expect(() =>
      parseProjectDirtyState({
        contentDirty: true,
        previewActive: false,
        projectGeneration: 2,
        sequence: 0,
      }),
    ).toThrow(/Invalid dirty state/i);
  });
});

describe("project dirty IPC ordering", () => {
  it("ignores stale generation and out-of-order previewActive updates", () => {
    const appState = createAppState();

    applyProjectDirtyState(appState, {
      contentDirty: false,
      previewActive: true,
      projectGeneration: 2,
      sequence: 99,
    });
    expect(appState.previewActive).toBe(false);

    applyProjectDirtyState(appState, {
      contentDirty: true,
      previewActive: true,
      projectGeneration: 3,
      sequence: 4,
    });
    expect(appState.previewActive).toBe(false);
    expect(appState.projectContentDirty).toBe(false);

    applyProjectDirtyState(appState, {
      contentDirty: true,
      previewActive: true,
      projectGeneration: 3,
      sequence: 6,
    });
    expect(appState.previewActive).toBe(true);
    expect(appState.projectContentDirty).toBe(true);
  });

  it("ignores previewActive=true while preview discard suppression is active", () => {
    const appState = createAppState({
      previewActive: false,
      previewActiveSuppressed: true,
      projectContentDirty: true,
    });

    applyProjectDirtyState(appState, {
      contentDirty: true,
      previewActive: true,
      projectGeneration: 3,
      sequence: 6,
    });

    expect(appState.previewActive).toBe(false);
    expect(appState.previewActiveSuppressed).toBe(true);
    expect(appState.projectContentDirty).toBe(true);
    expect(appState.dirtySequence).toBe(6);
  });

  it("clears preview suppression when renderer reports preview inactive", () => {
    const appState = createAppState({
      previewActiveSuppressed: true,
    });

    applyProjectDirtyState(appState, {
      contentDirty: true,
      previewActive: false,
      projectGeneration: 3,
      sequence: 7,
    });

    expect(appState.previewActive).toBe(false);
    expect(appState.previewActiveSuppressed).toBe(false);
  });
});

describe("close after failed open recent", () => {
  it("keeps preview inactive while allowing content dirty close prompts", () => {
    const appState = createAppState({
      previewActive: false,
      previewActiveSuppressed: true,
      projectContentDirty: true,
    });

    expect(appState.previewActive).toBe(false);

    applyProjectDirtyState(appState, {
      contentDirty: true,
      previewActive: true,
      projectGeneration: 3,
      sequence: 8,
    });
    expect(appState.previewActive).toBe(false);
  });
});
