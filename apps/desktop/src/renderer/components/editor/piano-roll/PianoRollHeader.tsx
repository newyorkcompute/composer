"use client";

import type { ReactNode } from "react";
import { ArrowDownUp, ArrowLeftRight, ChevronDown, Trash2 } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { EditorSlider } from "@/components/ui/editor-chrome";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@composer/ui/components/tooltip";
import { pitchRangeLabel } from "@/lib/editor/piano-roll";
import type { ChordTools } from "@/hooks/useChordTools";
import type { QuantizeFeel } from "@/lib/editor/piano-roll-note-edit";
import { SNAP_GRIDS, type SnapMode } from "@composer/song/snap-grid";
import type { MidiClip } from "@composer/song";
import { cn } from "@composer/ui/lib/utils";
import { ZoomGroup } from "../ZoomGroup";
import { ArpeggiateControl, StrumControl } from "./ChordControls";
import { PIANO_GESTURE_HELP } from "./piano-roll-ui";
import { QuantizeControls } from "./QuantizeControls";

export type PianoRollHeaderProps = {
  viewTabs: ReactNode;
  onCollapsedChange: (collapsed: boolean) => void;
  selectedClip: MidiClip | null;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  editableSelectedCount: number;
  velocityControlValue: number;
  velocityReadout: number | string;
  onVelocityChange: (value: number) => void;
  onVelocityCommit: () => void;
  snapMode: SnapMode;
  quantizeFeel: QuantizeFeel;
  onQuantizeFeelChange: (feel: QuantizeFeel) => void;
  onQuantizeSelectedNotes: () => void;
  chordTools: ChordTools;
  onDeleteSelectedNotes: () => void;
  horizontalZoomPercent: number;
  verticalZoomPercent: number;
  onZoomHorizontal: (direction: "in" | "out") => void;
  onResetTimeZoom: () => void;
  onZoomVertical: (direction: "in" | "out") => void;
  onResetVerticalZoom: () => void;
};

function clipReadOnlyStatus(
  isPreviewClip: boolean,
  isLockedClip: boolean,
): string {
  if (isPreviewClip) return " · preview (read-only)";
  if (isLockedClip) return " · locked (read-only)";
  return "";
}

function SelectedNoteControls({
  editableSelectedCount,
  velocityControlValue,
  velocityReadout,
  onVelocityChange,
  onVelocityCommit,
  snapMode,
  quantizeFeel,
  onQuantizeFeelChange,
  onQuantizeSelectedNotes,
  chordTools,
  onDeleteSelectedNotes,
}: Pick<
  PianoRollHeaderProps,
  | "editableSelectedCount"
  | "velocityControlValue"
  | "velocityReadout"
  | "onVelocityChange"
  | "onVelocityCommit"
  | "snapMode"
  | "quantizeFeel"
  | "onQuantizeFeelChange"
  | "onQuantizeSelectedNotes"
  | "chordTools"
  | "onDeleteSelectedNotes"
>) {
  const noteLabel = `${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"}`;

  return (
    <>
      <div className="editor-piano-roll-velocity">
        <span className="@max-[44rem]/piano-roll:hidden">Vel</span>
        <EditorSlider
          editor="velocity"
          min={1}
          max={127}
          step={1}
          value={velocityControlValue}
          onValueChange={(value) => onVelocityChange(value)}
          onValueCommit={onVelocityCommit}
          onBlur={onVelocityCommit}
          aria-label={`Velocity for ${noteLabel}`}
        />
        <span className="font-mono tabular-nums">{velocityReadout}</span>
      </div>
      <QuantizeControls
        noteLabel={noteLabel}
        snapMode={snapMode}
        feel={quantizeFeel}
        onFeelChange={onQuantizeFeelChange}
        onQuantize={onQuantizeSelectedNotes}
      />
      <ArpeggiateControl noteLabel={noteLabel} tools={chordTools} />
      <StrumControl noteLabel={noteLabel} tools={chordTools} />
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
  viewTabs,
  onCollapsedChange,
  selectedClip,
  isPreviewClip,
  isLockedClip,
  editableSelectedCount,
  velocityControlValue,
  velocityReadout,
  onVelocityChange,
  onVelocityCommit,
  snapMode,
  quantizeFeel,
  onQuantizeFeelChange,
  onQuantizeSelectedNotes,
  chordTools,
  onDeleteSelectedNotes,
  horizontalZoomPercent,
  verticalZoomPercent,
  onZoomHorizontal,
  onResetTimeZoom,
  onZoomVertical,
  onResetVerticalZoom,
}: PianoRollHeaderProps) {
  const statusSuffix = clipReadOnlyStatus(isPreviewClip, isLockedClip);

  return (
    // As tall as the zoom buttons, also while they are hidden. If it shrank when
    // a note is selected, the grid would move between the clicks of a double-click.
    <div className="editor-piano-roll-header min-h-10.25">
      <div className="flex min-w-0 items-center gap-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 shrink-0"
                onClick={() => onCollapsedChange(true)}
                aria-label="Collapse piano roll"
              />
            }
          >
            <ChevronDown size={14} />
          </TooltipTrigger>
          <TooltipContent side="bottom">Collapse piano roll</TooltipContent>
        </Tooltip>
        {viewTabs}
        <span className="truncate text-xs font-medium" title={selectedClip?.name}>
          {selectedClip ? selectedClip.name : "No MIDI clip selected"}
        </span>
        {selectedClip && (
          <span
            className={cn(
              "editor-detail-meta",
              editableSelectedCount > 0 && "@max-[44rem]/piano-roll:hidden",
            )}
          >
            {selectedClip.notes.length} notes{statusSuffix}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {editableSelectedCount > 0 && (
          <SelectedNoteControls
            editableSelectedCount={editableSelectedCount}
            velocityControlValue={velocityControlValue}
            velocityReadout={velocityReadout}
            onVelocityChange={onVelocityChange}
            onVelocityCommit={onVelocityCommit}
            snapMode={snapMode}
            quantizeFeel={quantizeFeel}
            onQuantizeFeelChange={onQuantizeFeelChange}
            onQuantizeSelectedNotes={onQuantizeSelectedNotes}
            chordTools={chordTools}
            onDeleteSelectedNotes={onDeleteSelectedNotes}
          />
        )}
        {/* A narrow panel keeps its room for what the selected notes need. */}
        <div
          className={cn(
            "flex items-center gap-2",
            editableSelectedCount > 0 && "@max-[64rem]/piano-roll:hidden",
          )}
        >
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
        </div>
        <span className="editor-detail-meta font-mono tabular-nums @max-[64rem]/piano-roll:hidden">
          {pitchRangeLabel()} · Snap {SNAP_GRIDS[snapMode].label}
        </span>
      </div>
    </div>
  );
}
