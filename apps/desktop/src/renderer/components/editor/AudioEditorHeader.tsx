"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { AudioClip } from "@/lib/project";

interface AudioEditorHeaderProps {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  selectedClip: AudioClip | null;
  trackName?: string;
  isPreviewClip: boolean;
  isLocked: boolean;
}

function formatBeats(beats: number): string {
  return beats.toFixed(beats % 1 === 0 ? 0 : 2);
}

export function AudioEditorHeader({
  collapsed,
  onCollapsedChange,
  selectedClip,
  trackName,
  isPreviewClip,
  isLocked,
}: AudioEditorHeaderProps) {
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
                aria-label={collapsed ? "Expand audio editor" : "Collapse audio editor"}
                aria-expanded={!collapsed}
                aria-pressed={!collapsed}
              />
            }
          >
            {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {collapsed ? "Expand audio editor" : "Collapse audio editor"}
          </TooltipContent>
        </Tooltip>
        <span className="editor-detail-mode">
          <span>Detail</span>
          <strong>Audio Inspector</strong>
        </span>
        <span className="truncate text-xs font-medium" title={selectedClip?.name}>
          {selectedClip ? selectedClip.name : "No audio clip selected"}
        </span>
        {selectedClip && (
          <span className="editor-detail-meta">
            {formatBeats(selectedClip.durationBeats)} beats
            {!collapsed && isPreviewClip ? " · preview (read-only)" : ""}
            {!collapsed && !isPreviewClip && isLocked ? " · locked (read-only)" : ""}
          </span>
        )}
      </div>
      {trackName && (
        <span className="editor-detail-meta">{trackName}</span>
      )}
    </div>
  );
}
