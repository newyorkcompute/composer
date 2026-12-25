"use client";

import { useSyncExternalStore } from "react";
import {
  getAutomationLaneUiSnapshot,
  subscribeAutomationLaneUi,
  type AutomationLaneUiSnapshot,
} from "@/lib/editor/automation-lane-ui-store";

export function useAutomationLaneUi(): AutomationLaneUiSnapshot {
  return useSyncExternalStore(subscribeAutomationLaneUi, getAutomationLaneUiSnapshot);
}
