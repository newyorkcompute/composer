"use client";

import { useState } from "react";
import {
  ChevronDown,
  Copy,
  ClipboardPaste,
  CopyPlus,
  Trash2,
  Scissors,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  useArrangementSession,
  type SnapMode,
} from "@/hooks/useArrangementSession";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";

const SNAP_OPTIONS: { mode: SnapMode; label: string; description: string }[] = [
  { mode: "bar", label: "Bar", description: "Snap to bar lines" },
  { mode: "beat", label: "Beat", description: "Snap to beats" },
  { mode: "quarter-beat", label: "1/4", description: "Snap to 1/4 beat" },
  { mode: "off", label: "Off", description: "No snap" },
];

export function ArrangementEditControls({
  commands,
}: {
  commands: ArrangementClipCommands;
}) {
  const { snapMode, setSnapMode } = useArrangementSession();
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);
  const {
    copy,
    paste,
    duplicate,
    deleteClips,
    split,
    canCopy,
    canPaste,
    canDuplicate,
    canDelete,
    canSplit,
  } = commands;
  const activeSnap =
    SNAP_OPTIONS.find((option) => option.mode === snapMode) ?? SNAP_OPTIONS[1]!;

  return (
    <>
      <Popover open={snapMenuOpen} onOpenChange={setSnapMenuOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Snap grid: ${activeSnap.label}`}
          >
            Snap {activeSnap.label}
            <ChevronDown size={14} className="opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-44 p-1">
          <div className="flex flex-col gap-0.5" role="menu" aria-label="Snap grid">
            {SNAP_OPTIONS.map((option) => (
              <Button
                key={option.mode}
                type="button"
                variant={snapMode === option.mode ? "secondary" : "ghost"}
                size="sm"
                className="h-auto justify-start py-2"
                role="menuitemradio"
                aria-checked={snapMode === option.mode}
                onClick={() => {
                  setSnapMenuOpen(false);
                  setSnapMode(option.mode);
                }}
              >
                <span className="flex flex-col items-start gap-0.5">
                  <span>{option.label}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </Button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <div className="flex items-center gap-0.5" role="group" aria-label="Clip editing">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canCopy}
              aria-label="Copy clips"
              onClick={copy}
            >
              <Copy size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Copy (Cmd/Ctrl+C)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canPaste}
              aria-label="Paste clips"
              onClick={paste}
            >
              <ClipboardPaste size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Paste at playhead (Cmd/Ctrl+V)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canDuplicate}
              aria-label="Duplicate clips"
              onClick={duplicate}
            >
              <CopyPlus size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Duplicate (Cmd/Ctrl+D)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canDelete}
              aria-label="Delete clips"
              onClick={deleteClips}
            >
              <Trash2 size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Delete (Delete/Backspace)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={!canSplit}
              aria-label="Split clips at playhead"
              onClick={split}
            >
              <Scissors size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Split at playhead (Cmd/Ctrl+E)</TooltipContent>
        </Tooltip>
      </div>
    </>
  );
}
