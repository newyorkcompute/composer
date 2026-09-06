"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  getAutomationLaneUiSnapshot,
  subscribeAutomationLaneUi,
  type AutomationLaneUiSnapshot,
} from "@/lib/editor/automation-lane-ui-store";

export function useAutomationLaneUi(): AutomationLaneUiSnapshot {
  const subscribe = useCallback((listener: () => void) => subscribeAutomationLaneUi(listener), []);
  const getSnapshot = useCallback(() => getAutomationLaneUiSnapshot(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
