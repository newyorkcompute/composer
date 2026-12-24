import {
  hasAutomationTarget,
  type TrackAutomationTarget,
} from "@composer/desktop/shared/automation-targets";
import type { TrackInserts } from "@composer/desktop/shared/track-inserts";
import { MAX_AUTOMATION_POINTS_PER_LANE } from "@composer/desktop/shared/track-automation";

export type AutomationLaneUiVisibleState = {
  visible: true;
  trackId: string;
  target: TrackAutomationTarget;
  selectedPointIds: readonly string[];
};

export type AutomationLaneUiSnapshot =
  | { visible: false }
  | AutomationLaneUiVisibleState;

const HIDDEN_SNAPSHOT: AutomationLaneUiSnapshot = { visible: false };

type VisibleState = AutomationLaneUiVisibleState;

let state: AutomationLaneUiSnapshot = HIDDEN_SNAPSHOT;
let cachedSnapshot: AutomationLaneUiSnapshot = HIDDEN_SNAPSHOT;
let activeProjectId: string | null = null;
const listeners = new Set<() => void>();

function normalizeSelectedPointIds(pointIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const pointId of pointIds) {
    if (!pointId || seen.has(pointId)) continue;
    seen.add(pointId);
    next.push(pointId);
    if (next.length >= MAX_AUTOMATION_POINTS_PER_LANE) break;
  }
  return next;
}

function cloneVisibleState(next: VisibleState): AutomationLaneUiVisibleState {
  return {
    visible: true,
    trackId: next.trackId,
    target: next.target,
    selectedPointIds: [...next.selectedPointIds],
  };
}

function visibleStatesEqual(
  left: AutomationLaneUiVisibleState,
  right: AutomationLaneUiVisibleState,
): boolean {
  if (left.trackId !== right.trackId || left.target !== right.target) return false;
  if (left.selectedPointIds.length !== right.selectedPointIds.length) return false;
  for (let index = 0; index < left.selectedPointIds.length; index += 1) {
    if (left.selectedPointIds[index] !== right.selectedPointIds[index]) return false;
  }
  return true;
}

function publish(next: AutomationLaneUiSnapshot): void {
  if (next.visible === false && state.visible === false) return;
  if (
    next.visible === true &&
    state.visible === true &&
    visibleStatesEqual(next, state)
  ) {
    return;
  }

  state = next;
  cachedSnapshot =
    next.visible === false ? HIDDEN_SNAPSHOT : cloneVisibleState(next);

  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Isolate listener failures from other subscribers.
    }
  }
}

export function subscribeAutomationLaneUi(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAutomationLaneUiSnapshot(): AutomationLaneUiSnapshot {
  return cachedSnapshot;
}

export function resetAutomationLaneUiForProject(
  projectId: string,
  tracks: readonly { id: string; inserts: TrackInserts }[],
): void {
  const projectChanged = activeProjectId !== null && activeProjectId !== projectId;
  activeProjectId = projectId;

  if (projectChanged) {
    publish(HIDDEN_SNAPSHOT);
    return;
  }

  if (state.visible === false) return;
  const { trackId, target } = state;
  const track = tracks.find(({ id }) => id === trackId);
  if (!track || !hasAutomationTarget(track.inserts, target)) {
    publish(HIDDEN_SNAPSHOT);
  }
}

export function hideAutomationLane(): void {
  if (state.visible === false) return;
  publish(HIDDEN_SNAPSHOT);
}

export function showAutomationLane(
  trackId: string,
  target: TrackAutomationTarget,
  selectedPointIds: readonly string[] = [],
): void {
  publish({
    visible: true,
    trackId,
    target,
    selectedPointIds: normalizeSelectedPointIds(selectedPointIds),
  });
}

export function setAutomationLaneTarget(target: TrackAutomationTarget): void {
  if (state.visible === false) return;
  if (state.target === target) return;
  publish({
    visible: true,
    trackId: state.trackId,
    target,
    selectedPointIds: [],
  });
}

export function clearAutomationPointSelection(): void {
  if (state.visible === false || state.selectedPointIds.length === 0) return;
  publish({
    visible: true,
    trackId: state.trackId,
    target: state.target,
    selectedPointIds: [],
  });
}

export function setAutomationPointSelection(pointIds: readonly string[]): void {
  if (state.visible === false) return;
  publish({
    visible: true,
    trackId: state.trackId,
    target: state.target,
    selectedPointIds: normalizeSelectedPointIds(pointIds),
  });
}

export function reconcileAutomationPointSelection(validPointIds: readonly string[]): void {
  if (state.visible === false || state.selectedPointIds.length === 0) return;
  const visible = state;
  const valid = new Set(validPointIds);
  const next = normalizeSelectedPointIds(
    visible.selectedPointIds.filter((pointId) => valid.has(pointId)),
  );
  if (
    next.length === visible.selectedPointIds.length &&
    next.every((pointId, index) => pointId === visible.selectedPointIds[index])
  ) {
    return;
  }
  publish({
    visible: true,
    trackId: visible.trackId,
    target: visible.target,
    selectedPointIds: next,
  });
}

export function toggleAutomationPointSelection(
  pointId: string,
  shiftKey = false,
): void {
  if (state.visible === false) return;
  const current = state.selectedPointIds;
  if (!shiftKey) {
    if (current.length === 1 && current[0] === pointId) return;
    publish({
      visible: true,
      trackId: state.trackId,
      target: state.target,
      selectedPointIds: [pointId],
    });
    return;
  }

  const exists = current.includes(pointId);
  const next = exists
    ? current.filter((id) => id !== pointId)
    : normalizeSelectedPointIds([...current, pointId]);
  publish({
    visible: true,
    trackId: state.trackId,
    target: state.target,
    selectedPointIds: next,
  });
}

export function isAutomationLaneActiveForTrack(trackId: string): boolean {
  return state.visible === true && state.trackId === trackId;
}

export function getActiveAutomationLaneUi(): AutomationLaneUiVisibleState | null {
  return state.visible === true ? state : null;
}

/** Test helper */
export function resetAutomationLaneUiStoreForTests(): void {
  activeProjectId = null;
  state = HIDDEN_SNAPSHOT;
  cachedSnapshot = HIDDEN_SNAPSHOT;
}

export function getAutomationLaneUiProjectIdForTests(): string | null {
  return activeProjectId;
}
