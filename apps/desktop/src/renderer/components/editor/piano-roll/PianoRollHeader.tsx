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
import { MidiDetailViewTabs } from "../MidiDetailViewTabs";
import type { MidiDetailView } from "../midi-detail-view";
import { clipReadOnlyStatusSuffix } from "../midi-detail-clip-status";
import { PIANO_GESTURE_HELP } from "./piano-roll-ui";

export type PianoRollHeaderProps = {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  detailView?: MidiDetailView;
  onDetailViewChange?: (view: MidiDetailView) => void;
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

function SelectedNoteControls({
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
}: Pick<
  PianoRollHeaderProps,
  | "editableSelectedCount"
  | "velocityControlValue"
  | "velocityReadout"
  | "onVelocityChange"
  | "onVelocityCommit"
  | "canQuantizeSelectedNotes"
  | "snapLabel"
  | "snapBeats"
  | "onQuantizeSelectedNotes"
  | "onDeleteSelectedNotes"
>) {
  const noteLabel = `${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"}`;

  return (
    <>
      <label className="editor-piano-roll-velocity">
        <span>Vel</span>
        <input
          type="range"
          min={1}
          max={127}
          step={1}
          value={velocityControlValue}
          onChange={(event) => onVelocityChange(Number(event.currentTarget.value))}
          onPointerUp={onVelocityCommit}
          onKeyUp={(event) => {
            if (event.key === "Enter") onVelocityCommit();
          }}
          onBlur={onVelocityCommit}
          aria-label={`Velocity for ${noteLabel}`}
        />
        <span className="font-mono tabular-nums">{velocityReadout}</span>
      </label>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="quiet"
              size="caption"
              onClick={onQuantizeSelectedNotes}
              disabled={!canQuantizeSelectedNotes}
              focusableWhenDisabled
              aria-label={`Quantize ${noteLabel} to ${snapLabel}`}
            />
          }
        >
          Quantize
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {snapBeats === null
            ? "Enable snap to quantize selected notes"
            : `Quantize selected notes to ${snapLabel}`}
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="danger-quiet"
              size="icon-quiet"
              onClick={onDeleteSelectedNotes}
              aria-label={`Delete ${noteLabel}`}
            />
          }
        >
          <Trash2 size={12} />
        </TooltipTrigger>
        <TooltipContent side="bottom">Delete {noteLabel}</TooltipContent>
      </Tooltip>
    </>
  );
}

export function PianoRollHeader({
  collapsed,
  onCollapsedChange,
  detailView,
  onDetailViewChange,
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
  const collapseLabel = collapsed ? "Expand piano roll" : "Collapse piano roll";
  const statusSuffix = clipReadOnlyStatusSuffix(
    collapsed,
    isPreviewClip,
    isLockedClip,
  );

  return (
    <div className="editor-piano-roll-header">
      <div className="flex min-w-0 items-center gap-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 shrink-0"
                onClick={() => onCollapsedChange(!collapsed)}
                aria-label={collapseLabel}
                aria-expanded={!collapsed}
                aria-pressed={!collapsed}
              />
            }
          >
            {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </TooltipTrigger>
          <TooltipContent side="bottom">{collapseLabel}</TooltipContent>
        </Tooltip>
        <span className="editor-detail-mode">
          <span>Detail</span>
          <strong>Piano Roll</strong>
        </span>
        {detailView && onDetailViewChange ? (
          <MidiDetailViewTabs
            value={detailView}
            onValueChange={onDetailViewChange}
          />
        ) : null}
        <span className="truncate text-xs font-medium" title={selectedClip?.name}>
          {selectedClip ? selectedClip.name : "No MIDI clip selected"}
        </span>
        {selectedClip && (
          <span className="editor-detail-meta">
            {selectedClip.notes.length} notes{statusSuffix}
          </span>
        )}
      </div>
      {!collapsed && (
        <div className="flex shrink-0 items-center gap-2">
          {editableSelectedCount > 0 && (
            <SelectedNoteControls
              editableSelectedCount={editableSelectedCount}
              velocityControlValue={velocityControlValue}
              velocityReadout={velocityReadout}
              onVelocityChange={onVelocityChange}
              onVelocityCommit={onVelocityCommit}
              canQuantizeSelectedNotes={canQuantizeSelectedNotes}
              snapLabel={snapLabel}
              snapBeats={snapBeats}
              onQuantizeSelectedNotes={onQuantizeSelectedNotes}
              onDeleteSelectedNotes={onDeleteSelectedNotes}
            />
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
