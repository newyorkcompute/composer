import type { ProjectWindowState } from "../project-window";
import { parseProjectDirtyState } from "./ipc-utils";

export function applyProjectDirtyState(
  state: ProjectWindowState,
  dirty: unknown,
): void {
  const reported = parseProjectDirtyState(dirty);
  if (reported.projectGeneration < state.dirtyProjectGeneration) return;
  if (
    reported.projectGeneration === state.dirtyProjectGeneration &&
    reported.sequence <= state.dirtySequence
  ) {
    return;
  }

  if (!reported.previewActive) state.previewActiveSuppressed = false;
  state.projectContentDirty = reported.contentDirty;
  state.previewActive = reported.previewActive && !state.previewActiveSuppressed;
  state.dirtyProjectGeneration = reported.projectGeneration;
  state.dirtySequence = reported.sequence;
}

/** For a song that has just replaced another one, so nothing about it is unsaved. */
export function markProjectOpened(state: ProjectWindowState, projectGeneration: number): void {
  state.projectContentDirty = false;
  state.previewActive = false;
  state.previewActiveSuppressed = false;
  state.dirtyProjectGeneration = projectGeneration;
}
