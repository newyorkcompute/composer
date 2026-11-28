"use client";

import type { CSSProperties, ReactNode, MouseEvent, PointerEvent } from "react";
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

function clipLaneTrackRowClassName(input: {
  isAudible: boolean;
  isSelected: boolean;
  isDragging: boolean;
  automationActive: boolean;
  hasExpandedTakeFolder: boolean;
}): string {
  return cn(
    "editor-clip-row",
    !input.isAudible && "is-inaudible",
    input.automationActive && "has-automation-lane",
    input.hasExpandedTakeFolder && "has-expanded-take-folder",
    input.isSelected && "is-selected",
    input.isDragging && "is-dragging",
  );
}

function clipLaneTrackRowStyle(
  trackRowHeight: number,
  effectiveRowHeight: number | undefined,
): CSSProperties {
  return {
    "--clip-row-height": `${effectiveRowHeight ?? trackRowHeight}px`,
  } as CSSProperties;
}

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
  const rowInteractive = !automationActive;

  return (
    <div
      className={clipLaneTrackRowClassName({
        isAudible,
        isSelected,
        isDragging,
        automationActive,
        hasExpandedTakeFolder,
      })}
      style={clipLaneTrackRowStyle(trackRowHeight, effectiveRowHeight)}
      data-audible={isAudible ? "true" : "false"}
      data-automation-active={automationActive ? "true" : "false"}
      data-selected={isSelected ? "true" : "false"}
      data-dragging={isDragging ? "true" : "false"}
      onPointerDown={rowInteractive ? onRowPointerDown : undefined}
      onContextMenuCapture={rowInteractive ? onRowContextMenuCapture : undefined}
      onContextMenu={rowInteractive ? onRowContextMenu : undefined}
      role="row"
      tabIndex={rowInteractive ? 0 : -1}
      data-track-id={trackId}
      data-track-index={trackIndex}
      data-testid="clip-lane-track-row"
    >
      {children}
    </div>
  );
}
