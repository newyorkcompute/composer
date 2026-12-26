"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@composer/ui/components/tooltip";
import type { AudioClip } from "@composer/song";

interface AudioEditorHeaderProps {
  viewTabs: ReactNode;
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
  viewTabs,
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
                onClick={() => onCollapsedChange(true)}
                aria-label="Collapse audio editor"
                aria-expanded
                aria-pressed
              />
            }
          >
            <ChevronDown size={14} />
          </TooltipTrigger>
          <TooltipContent side="bottom">Collapse audio editor</TooltipContent>
        </Tooltip>
        {viewTabs}
        <span className="truncate text-xs font-medium" title={selectedClip?.name}>
          {selectedClip ? selectedClip.name : "No audio clip selected"}
        </span>
        {selectedClip && (
          <span className="editor-detail-meta">
            {formatBeats(selectedClip.durationBeats)} beats
            {isPreviewClip ? " · preview (read-only)" : ""}
            {!isPreviewClip && isLocked ? " · locked (read-only)" : ""}
          </span>
        )}
      </div>
      {trackName && (
        <span className="editor-detail-meta">{trackName}</span>
      )}
    </div>
  );
}
