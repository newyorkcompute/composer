import {
  hasAutomationTarget,
  type TrackAutomationTarget,
} from "@composer/song/automation-targets";
import type { TrackInserts } from "@composer/song/track-inserts";
import {
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
} from "@composer/song/track-automation";
import type { Selection, Track } from "@composer/song";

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

let state: AutomationLaneUiSnapshot = HIDDEN_SNAPSHOT;
let activeProjectId: string | null = null;
/** Opened with the A key, the lane moves to whichever track is selected. */
let followsSelection = false;
/** The curve each track last showed. */
const lastTargets = new Map<string, TrackAutomationTarget>();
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
  if (next.visible) lastTargets.set(next.trackId, next.target);
  else followsSelection = false;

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
  return state;
}

export function resetAutomationLaneUiForProject(
  projectId: string,
  tracks: readonly { id: string; inserts: TrackInserts }[],
): void {
  const projectChanged = activeProjectId !== null && activeProjectId !== projectId;
  activeProjectId = projectId;

  if (projectChanged) {
    lastTargets.clear();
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

/** The curve last shown, unless it's empty and another has points. */
function resolveTargetToShow(track: Track): TrackAutomationTarget {
  const lastTarget = lastTargets.get(track.id);
  const last = lastTarget && hasAutomationTarget(track.inserts, lastTarget) ? lastTarget : undefined;
  if (last && getAutomationLane(track.automation, last)?.points.length) return last;
  const drawn = track.automation.find(({ points }) => points.length > 0);
  return drawn?.target ?? last ?? "track.volume";
}

function showSelectedTrack(selectedTrackIds: readonly string[], tracks: readonly Track[]): void {
  const selected = new Set(selectedTrackIds);
  const track = tracks.find(({ id }) => selected.has(id));
  if (track) showAutomationLane(track.id, resolveTargetToShow(track));
}

/** Shows the selected track's automation, or hides it if it's already in view. */
export function toggleAutomationView(
  { trackIds }: Pick<Selection, "trackIds">,
  tracks: readonly Track[],
): void {
  if (state.visible && (trackIds.length === 0 || trackIds.includes(state.trackId))) {
    hideAutomationLane();
    return;
  }
  showSelectedTrack(trackIds, tracks);
  followsSelection = state.visible;
}

/**
 * Moves the view to a newly selected track. Clicking a clip selects its track too, but leaves
 * the view where it is: a lane covers its track's clips, so they couldn't be moved or opened.
 */
export function followAutomationView(
  { trackIds, clipIds }: Pick<Selection, "trackIds" | "clipIds">,
  tracks: readonly Track[],
): void {
  if (!followsSelection || !state.visible) return;
  if (clipIds.length > 0 || trackIds.includes(state.trackId)) return;
  showSelectedTrack(trackIds, tracks);
}

export function clearAutomationPointSelection(): void {
  if (state.visible === false) return;
  publish({ ...state, selectedPointIds: [] });
}

export function setAutomationPointSelection(pointIds: readonly string[]): void {
  if (state.visible === false) return;
  publish({ ...state, selectedPointIds: normalizeSelectedPointIds(pointIds) });
}

export function reconcileAutomationPointSelection(validPointIds: readonly string[]): void {
  if (state.visible === false) return;
  const valid = new Set(validPointIds);
  publish({
    ...state,
    selectedPointIds: state.selectedPointIds.filter((pointId) => valid.has(pointId)),
  });
}

export function toggleAutomationPointSelection(pointId: string, shiftKey = false): void {
  if (state.visible === false) return;
  const current = state.selectedPointIds;
  if (!shiftKey) {
    publish({ ...state, selectedPointIds: [pointId] });
  } else if (current.includes(pointId)) {
    publish({ ...state, selectedPointIds: current.filter((id) => id !== pointId) });
  } else {
    publish({ ...state, selectedPointIds: normalizeSelectedPointIds([...current, pointId]) });
  }
}

export function getActiveAutomationLaneUi(): AutomationLaneUiVisibleState | null {
  return state.visible === true ? state : null;
}

/** Test helper */
export function resetAutomationLaneUiStoreForTests(): void {
  activeProjectId = null;
  followsSelection = false;
  lastTargets.clear();
  state = HIDDEN_SNAPSHOT;
}
