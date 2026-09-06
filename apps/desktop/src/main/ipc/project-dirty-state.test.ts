import { describe, expect, it } from "vitest";

import type { MainAppState } from "./types";
import { parseProjectDirtyState } from "./ipc-utils";

function applyProjectDirtyState(
  appState: MainAppState,
  dirty: unknown,
): MainAppState {
  const state = parseProjectDirtyState(dirty);
  if (state.projectGeneration < appState.dirtyProjectGeneration) {
    return appState;
  }
  if (
    state.projectGeneration === appState.dirtyProjectGeneration &&
    state.sequence <= appState.dirtySequence
  ) {
    return appState;
  }
  return {
    ...appState,
    projectContentDirty: state.contentDirty,
    previewActive: state.previewActive,
    dirtyProjectGeneration: state.projectGeneration,
    dirtySequence: state.sequence,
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
    let appState: MainAppState = {
      projectContentDirty: false,
      previewActive: false,
      dirtyProjectGeneration: 3,
      dirtySequence: 5,
      forceClose: false,
      menuCanUndo: false,
      menuCanRedo: false,
    };

    appState = applyProjectDirtyState(appState, {
      contentDirty: false,
      previewActive: true,
      projectGeneration: 2,
      sequence: 99,
    });
    expect(appState.previewActive).toBe(false);

    appState = applyProjectDirtyState(appState, {
      contentDirty: true,
      previewActive: true,
      projectGeneration: 3,
      sequence: 4,
    });
    expect(appState.previewActive).toBe(false);
    expect(appState.projectContentDirty).toBe(false);

    appState = applyProjectDirtyState(appState, {
      contentDirty: true,
      previewActive: true,
      projectGeneration: 3,
      sequence: 6,
    });
    expect(appState.previewActive).toBe(true);
    expect(appState.projectContentDirty).toBe(true);
  });
});
