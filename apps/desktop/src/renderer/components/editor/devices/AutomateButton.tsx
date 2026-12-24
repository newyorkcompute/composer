"use client";

import { Spline } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import { hideAutomationLane, showAutomationLane } from "@/lib/editor/automation-lane-ui-store";
import {
  getAutomationTargetSpec,
  insertAutomationTarget,
} from "@composer/desktop/shared/automation-targets";
import { getAutomationLane, type TrackAutomation } from "@composer/desktop/shared/track-automation";
import type { TrackInsert } from "@composer/desktop/shared/track-inserts";

/** Shows a setting's curve on its track, where it can be drawn. */
export function AutomateButton({
  trackId,
  automation,
  insert,
  param,
}: {
  trackId: string;
  automation: TrackAutomation;
  insert: TrackInsert;
  param: string;
}) {
  const laneUi = useAutomationLaneUi();
  const target = insertAutomationTarget(insert, param);
  if (!target) return null;

  const { label } = getAutomationTargetSpec(target);
  const hasCurve = (getAutomationLane(automation, target)?.points.length ?? 0) > 0;
  const isShown = laneUi.visible && laneUi.trackId === trackId && laneUi.target === target;
  return (
    <EditorButton
      editor="device-automate"
      active={hasCurve}
      aria-pressed={isShown}
      aria-label={`Automate ${label}`}
      title={isShown ? "Hide the curve" : "Change this over time"}
      onClick={() => (isShown ? hideAutomationLane() : showAutomationLane(trackId, target))}
    >
      <Spline size={11} aria-hidden />
    </EditorButton>
  );
}
