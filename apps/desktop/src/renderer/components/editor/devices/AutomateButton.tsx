"use client";

import { Spline } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import {
  hideAutomationLane,
  isAutomationShown,
  showAutomationLane,
} from "@/lib/editor/automation-lane-ui-store";
import {
  automationLabel,
  insertAutomationTarget,
} from "@composer/song/automation-targets";
import { getAutomationLane, type TrackAutomation } from "@composer/song/track-automation";
import type { TrackInsert } from "@composer/song/track-inserts";

/** Shows a setting's curve in the arrangement, where it can be drawn. */
export function AutomateButton({
  channelId,
  automation,
  insert,
  param,
}: {
  channelId: string;
  automation: TrackAutomation;
  insert: TrackInsert;
  param: string;
}) {
  const laneUi = useAutomationLaneUi();
  const target = insertAutomationTarget(insert, param);
  if (!target) return null;

  const label = automationLabel({ inserts: [insert] }, target);
  const hasCurve = (getAutomationLane(automation, target)?.points.length ?? 0) > 0;
  const isShown = isAutomationShown(laneUi, channelId) && laneUi.target === target;
  return (
    <EditorButton
      editor="device-automate"
      active={hasCurve}
      aria-pressed={isShown}
      aria-label={`Automate ${label}`}
      title={isShown ? "Hide the curve" : "Change this over time"}
      onClick={() => (isShown ? hideAutomationLane() : showAutomationLane(channelId, target))}
    >
      <Spline size={11} aria-hidden />
    </EditorButton>
  );
}
