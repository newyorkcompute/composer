"use client";

import type { ReactNode, MouseEvent, PointerEvent } from "react";
import type { AutomationLaneUiSnapshot } from "@/lib/editor/automation-lane-ui-store";

export function resolveClipLaneAutomationActive(
  automationUi: AutomationLaneUiSnapshot,
  trackId: string,
): boolean {
  return automationUi.visible === true && automationUi.trackId === trackId;
}

export type ClipLaneTrackRowProps = {
  trackId: string;
  trackIndex: number;
  isAudible: boolean;
  trackRowHeight: number;
  automationActive: boolean;
  onRowPointerDown?: (event: PointerEvent<HTMLDivElement>) => void;
  onRowContextMenu?: (event: MouseEvent<HTMLDivElement>) => void;
  onRowContextMenuCapture?: (event: MouseEvent<HTMLDivElement>) => void;
  children: ReactNode;
};

export function ClipLaneTrackRow({
  trackId,
  trackIndex,
  isAudible,
  trackRowHeight,
  automationActive,
  onRowPointerDown,
  onRowContextMenu,
  onRowContextMenuCapture,
  children,
}: ClipLaneTrackRowProps) {
  return (
    <div
      className={`editor-clip-row${isAudible ? "" : " is-inaudible"}${automationActive ? " has-automation-lane" : ""}`}
      style={{ height: trackRowHeight }}
      data-audible={isAudible ? "true" : "false"}
      data-automation-active={automationActive ? "true" : "false"}
      onPointerDown={automationActive ? undefined : onRowPointerDown}
      onContextMenuCapture={automationActive ? undefined : onRowContextMenuCapture}
      onContextMenu={automationActive ? undefined : onRowContextMenu}
      role="row"
      tabIndex={automationActive ? -1 : 0}
      data-track-id={trackId}
      data-track-index={trackIndex}
      data-testid="clip-lane-track-row"
    >
      {children}
    </div>
  );
}
