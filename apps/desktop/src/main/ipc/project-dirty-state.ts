import { parseProjectDirtyState } from "./ipc-utils";
import type { MainAppState } from "./types";

export function applyProjectDirtyState(
  appState: MainAppState,
  dirty: unknown,
): void {
  const state = parseProjectDirtyState(dirty);
  if (state.projectGeneration < appState.dirtyProjectGeneration) return;
  if (
    state.projectGeneration === appState.dirtyProjectGeneration &&
    state.sequence <= appState.dirtySequence
  ) {
    return;
  }

  if (!state.previewActive) appState.previewActiveSuppressed = false;
  appState.projectContentDirty = state.contentDirty;
  appState.previewActive = state.previewActive && !appState.previewActiveSuppressed;
  appState.dirtyProjectGeneration = state.projectGeneration;
  appState.dirtySequence = state.sequence;
}
