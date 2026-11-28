"use client";

import { ChevronDown, ChevronUp, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { MidiClip } from "@/lib/project";
import { clipReadOnlyStatusSuffix } from "../midi-detail-clip-status";
import { MidiDetailViewTabs } from "../MidiDetailViewTabs";
import type { MidiDetailView } from "../midi-detail-view";

export type ScoreHeaderProps = {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  detailView: MidiDetailView;
  onDetailViewChange: (view: MidiDetailView) => void;
  selectedClip: MidiClip | null;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  canExportMusicXml: boolean;
  onExportMusicXml: () => void;
  onImportMusicXml: () => void;
};

export function ScoreHeader({
  collapsed,
  onCollapsedChange,
  detailView,
  onDetailViewChange,
  selectedClip,
  isPreviewClip,
  isLockedClip,
  canExportMusicXml,
  onExportMusicXml,
  onImportMusicXml,
}: ScoreHeaderProps) {
  const collapseLabel = collapsed ? "Expand score" : "Collapse score";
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
          <strong>Score</strong>
        </span>
        <MidiDetailViewTabs
          value={detailView}
          onValueChange={onDetailViewChange}
        />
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
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="quiet"
                  size="caption"
                  onClick={onImportMusicXml}
                  aria-label="Import MusicXML"
                />
              }
            >
              <Upload size={12} aria-hidden />
              Import MusicXML
            </TooltipTrigger>
            <TooltipContent side="bottom">
              Import a MusicXML part as a new MIDI clip
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="quiet"
                  size="caption"
                  onClick={onExportMusicXml}
                  disabled={!canExportMusicXml}
                  focusableWhenDisabled
                  aria-label="Export MusicXML"
                />
              }
            >
              <Download size={12} aria-hidden />
              Export MusicXML
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {canExportMusicXml
                ? "Export this song’s MIDI tracks as MusicXML"
                : "No MIDI notes to export"}
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
