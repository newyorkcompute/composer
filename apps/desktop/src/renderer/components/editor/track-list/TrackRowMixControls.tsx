"use client";

import type { StoreAction, Track } from "@/lib/project";
import type { AutomationLaneUiSnapshot } from "@/lib/editor/automation-lane-ui-store";
import { getAutomationLane } from "@composer/desktop/shared/track-automation";
import { PanKnob } from "./PanKnob";
import { RowFader } from "./RowFader";

type TrackRowMixControlsProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  automationUi: AutomationLaneUiSnapshot;
};

function baselineTooltip(
  track: Track,
  target: "track.volume" | "track.pan",
  automationUi: AutomationLaneUiSnapshot,
): string | undefined {
  if (automationUi.visible === false || automationUi.trackId !== track.id) return undefined;
  const lane = getAutomationLane(track.automation, target);
  if (!lane || lane.points.length === 0) return undefined;
  return target === "track.volume"
    ? "Baseline volume before the first automation point"
    : "Baseline pan before the first automation point";
}

export function TrackRowMixControls({ track, dispatch, automationUi }: TrackRowMixControlsProps) {
  return (
    <div className="editor-track-mix-controls">
      <RowFader
        channel={track}
        hint={baselineTooltip(track, "track.volume", automationUi)}
        onCommit={(volume) => dispatch({ type: "SET_TRACK_VOLUME", trackId: track.id, volume })}
      />
      <PanKnob
        label={`${track.name} pan`}
        value={track.pan}
        hint={baselineTooltip(track, "track.pan", automationUi)}
        onCommit={(pan) => dispatch({ type: "SET_TRACK_PAN", trackId: track.id, pan })}
      />
    </div>
  );
}
