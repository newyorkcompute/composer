import {
  hasAutomationTarget,
  volumeTargetOf,
  type TrackAutomationTarget,
} from "@composer/song/automation-targets";
import {
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
} from "@composer/song/track-automation";
import {
  automationChannels,
  findAutomationChannel,
  type AutomationChannel,
  type Project,
} from "@composer/song";

export type AutomationLaneUiVisibleState = {
  visible: true;
  /** A track, a group, or the whole mix. */
  channelId: string;
  target: TrackAutomationTarget;
  selectedPointIds: readonly string[];
};

export type AutomationLaneUiSnapshot =
  | { visible: false }
  | AutomationLaneUiVisibleState;

export function isAutomationShown(
  ui: AutomationLaneUiSnapshot,
  channelId: string,
): ui is AutomationLaneUiVisibleState {
  return ui.visible && ui.channelId === channelId;
}

const HIDDEN_SNAPSHOT: AutomationLaneUiSnapshot = { visible: false };

let state: AutomationLaneUiSnapshot = HIDDEN_SNAPSHOT;
let activeProjectId: string | null = null;
/** Opened with the A key, the lane moves to whatever is selected. */
let followsSelection = false;
/** The curve each channel last showed. */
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
  if (left.channelId !== right.channelId || left.target !== right.target) return false;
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
  if (next.visible) lastTargets.set(next.channelId, next.target);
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

export function resetAutomationLaneUiForProject(project: Project): void {
  const projectChanged = activeProjectId !== null && activeProjectId !== project.id;
  activeProjectId = project.id;

  if (projectChanged) {
    lastTargets.clear();
    publish(HIDDEN_SNAPSHOT);
    return;
  }

  if (state.visible === false) return;
  const channel = findAutomationChannel(project, state.channelId);
  if (!channel || !hasAutomationTarget(channel, state.target)) {
    publish(HIDDEN_SNAPSHOT);
  }
}

export function hideAutomationLane(): void {
  publish(HIDDEN_SNAPSHOT);
}

export function showAutomationLane(
  channelId: string,
  target: TrackAutomationTarget,
  selectedPointIds: readonly string[] = [],
): void {
  publish({
    visible: true,
    channelId,
    target,
    selectedPointIds: normalizeSelectedPointIds(selectedPointIds),
  });
}

/** The curve last shown, unless it's empty and another has points. */
function resolveTargetToShow(channel: AutomationChannel): TrackAutomationTarget {
  const lastTarget = lastTargets.get(channel.id);
  const last = lastTarget && hasAutomationTarget(channel, lastTarget) ? lastTarget : undefined;
  if (last && getAutomationLane(channel.automation, last)?.points.length) return last;
  const drawn = channel.automation.find(({ points }) => points.length > 0);
  return drawn?.target ?? last ?? volumeTargetOf(channel);
}

/** Tracks, or the one group, effect or whole mix that is open instead. */
function selectedChannelIds({ selection }: Project): readonly string[] {
  return selection.channelId === undefined ? selection.trackIds : [selection.channelId];
}

function showSelectedChannel(project: Project): void {
  const selected = new Set(selectedChannelIds(project));
  const channel = automationChannels(project).find(({ id }) => selected.has(id));
  if (channel) showAutomationLane(channel.id, resolveTargetToShow(channel));
}

/** Shows the automation of the selected track, group or whole mix, or hides it if it's in view. */
export function toggleAutomationView(project: Project): void {
  const selected = selectedChannelIds(project);
  if (state.visible && (selected.length === 0 || selected.includes(state.channelId))) {
    hideAutomationLane();
    return;
  }
  showSelectedChannel(project);
  followsSelection = state.visible;
}

/**
 * Moves the view to a newly selected track or group. Clicking a clip selects its track too, but
 * leaves the view where it is: a lane covers its track's clips, so they couldn't be moved or opened.
 */
export function followAutomationView(project: Project): void {
  if (!followsSelection || !state.visible) return;
  if (project.selection.clipIds.length > 0) return;
  if (selectedChannelIds(project).includes(state.channelId)) return;
  showSelectedChannel(project);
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
