"use client";

import type { ReactNode, MouseEvent, PointerEvent } from "react";
import type { AutomationLaneUiSnapshot } from "@/lib/editor/automation-lane-ui-store";
import { cn } from "@/lib/utils";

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
  isSelected: boolean;
  isDragging: boolean;
  trackRowHeight: number;
  effectiveRowHeight?: number;
  hasExpandedTakeFolder?: boolean;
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
  isSelected,
  isDragging,
  trackRowHeight,
  effectiveRowHeight,
  hasExpandedTakeFolder = false,
  automationActive,
  onRowPointerDown,
  onRowContextMenu,
  onRowContextMenuCapture,
  children,
}: ClipLaneTrackRowProps) {
  return (
    <div
      className={cn(
        "editor-clip-row",
        !isAudible && "is-inaudible",
        automationActive && "has-automation-lane",
        hasExpandedTakeFolder && "has-expanded-take-folder",
        isSelected && "is-selected",
        isDragging && "is-dragging",
      )}
      style={{
        "--clip-row-height": `${effectiveRowHeight ?? trackRowHeight}px`,
        ...(hasExpandedTakeFolder
          ? { "--take-lane-height": `${trackRowHeight}px` }
          : {}),
      }}
      data-audible={isAudible ? "true" : "false"}
      data-automation-active={automationActive ? "true" : "false"}
      data-selected={isSelected ? "true" : "false"}
      data-dragging={isDragging ? "true" : "false"}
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
