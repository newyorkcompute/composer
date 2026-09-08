"use client";

import { ArrowDownUp, ArrowLeftRight, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { pitchRangeLabel } from "@/lib/editor/piano-roll";
import type { MidiClip } from "@/lib/project";
import { ZoomGroup } from "../ZoomGroup";
import { PIANO_GESTURE_HELP } from "./piano-roll-ui";

export type PianoRollHeaderProps = {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  selectedClip: MidiClip | null;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  editableSelectedCount: number;
  velocityControlValue: number;
  velocityReadout: number | string;
  onVelocityChange: (value: number) => void;
  onVelocityCommit: () => void;
  canQuantizeSelectedNotes: boolean;
  snapLabel: string;
  snapBeats: number | null;
  onQuantizeSelectedNotes: () => void;
  onDeleteSelectedNotes: () => void;
  horizontalZoomPercent: number;
  verticalZoomPercent: number;
  onZoomHorizontal: (direction: "in" | "out") => void;
  onResetTimeZoom: () => void;
  onZoomVertical: (direction: "in" | "out") => void;
  onResetVerticalZoom: () => void;
};

export function PianoRollHeader({
  collapsed,
  onCollapsedChange,
  selectedClip,
  isPreviewClip,
  isLockedClip,
  editableSelectedCount,
  velocityControlValue,
  velocityReadout,
  onVelocityChange,
  onVelocityCommit,
  canQuantizeSelectedNotes,
  snapLabel,
  snapBeats,
  onQuantizeSelectedNotes,
  onDeleteSelectedNotes,
  horizontalZoomPercent,
  verticalZoomPercent,
  onZoomHorizontal,
  onResetTimeZoom,
  onZoomVertical,
  onResetVerticalZoom,
}: PianoRollHeaderProps) {
  return (
    <div className="editor-piano-roll-header">
      <div className="flex min-w-0 items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6 shrink-0"
              onClick={() => onCollapsedChange(!collapsed)}
              aria-label={collapsed ? "Expand piano roll" : "Collapse piano roll"}
              aria-expanded={!collapsed}
              aria-pressed={!collapsed}
            >
              {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {collapsed ? "Expand piano roll" : "Collapse piano roll"}
          </TooltipContent>
        </Tooltip>
        <span className="editor-detail-mode">
          <span>Detail</span>
          <strong>Piano Roll</strong>
        </span>
        <span className="truncate text-xs font-medium" title={selectedClip?.name}>
          {selectedClip ? selectedClip.name : "No MIDI clip selected"}
        </span>
        {selectedClip && (
          <span className="editor-detail-meta">
            {selectedClip.notes.length} notes
            {!collapsed && isPreviewClip ? " · preview (read-only)" : ""}
            {!collapsed && !isPreviewClip && isLockedClip ? " · locked (read-only)" : ""}
          </span>
        )}
      </div>
      {!collapsed && (
        <div className="flex shrink-0 items-center gap-2">
          {editableSelectedCount > 0 && (
            <>
              <label className="editor-piano-roll-velocity">
                <span>Vel</span>
                <input
                  type="range"
                  min={1}
                  max={127}
                  step={1}
                  value={velocityControlValue}
                  onChange={(event) =>
                    onVelocityChange(Number(event.currentTarget.value))
                  }
                  onPointerUp={onVelocityCommit}
                  onKeyUp={(event) => {
                    if (event.key === "Enter") onVelocityCommit();
                  }}
                  onBlur={onVelocityCommit}
                  aria-label={`Velocity for ${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"}`}
                />
                <span className="font-mono tabular-nums">{velocityReadout}</span>
              </label>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-[0.6875rem] text-muted-foreground"
                    onClick={onQuantizeSelectedNotes}
                    disabled={!canQuantizeSelectedNotes}
                    aria-label={`Quantize ${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"} to ${snapLabel}`}
                  >
                    Quantize
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {snapBeats === null
                    ? "Enable snap to quantize selected notes"
                    : `Quantize selected notes to ${snapLabel}`}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="h-6 w-6 text-muted-foreground hover:text-destructive"
                    onClick={onDeleteSelectedNotes}
                    aria-label={`Delete ${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"}`}
                  >
                    <Trash2 size={12} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  Delete {editableSelectedCount} selected note
                  {editableSelectedCount === 1 ? "" : "s"}
                </TooltipContent>
              </Tooltip>
            </>
          )}
          <ZoomGroup
            label="Time"
            icon={<ArrowLeftRight size={12} />}
            percent={horizontalZoomPercent}
            onZoomIn={() => onZoomHorizontal("in")}
            onZoomOut={() => onZoomHorizontal("out")}
            onReset={onResetTimeZoom}
            tooltip={`Time zoom · ${PIANO_GESTURE_HELP}`}
          />
          <ZoomGroup
            label="Pitch height"
            icon={<ArrowDownUp size={12} />}
            percent={verticalZoomPercent}
            onZoomIn={() => onZoomVertical("in")}
            onZoomOut={() => onZoomVertical("out")}
            onReset={onResetVerticalZoom}
            tooltip={`Pitch height zoom · ${PIANO_GESTURE_HELP}`}
          />
          <span className="editor-detail-meta font-mono tabular-nums">
            {pitchRangeLabel()} · Snap {snapLabel}
          </span>
        </div>
      )}
    </div>
  );
}
