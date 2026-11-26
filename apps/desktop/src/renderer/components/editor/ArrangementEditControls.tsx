"use client";

import {
  ChevronDown,
  Copy,
  ClipboardPaste,
  CopyPlus,
  Trash2,
  Scissors,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/menu";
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
      <Menu>
        <MenuTrigger
          className={buttonVariants({ variant: "ghost", size: "sm" })}
          aria-label={`Snap grid: ${activeSnap.label}`}
        >
          Snap {activeSnap.label}
          <ChevronDown size={14} className="opacity-60" aria-hidden />
        </MenuTrigger>
        <MenuContent align="end" className="w-44" aria-label="Snap grid">
          <MenuRadioGroup
            name="snap-grid"
            value={snapMode}
            onValueChange={(next) => setSnapMode(next as SnapMode)}
            className="flex flex-col gap-0.5"
          >
            {SNAP_OPTIONS.map((option) => (
              <MenuRadioItem
                key={option.mode}
                value={option.mode}
                label={option.label}
                closeOnSelect
              >
                <span className="flex flex-col items-start gap-0.5">
                  <span>{option.label}</span>{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {option.description}
                  </span>
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <div className="flex items-center gap-0.5" role="group" aria-label="Clip editing">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!canCopy}
                focusableWhenDisabled
                aria-label="Copy clips"
                onClick={copy}
              />
            }
          >
            <Copy size={14} />
          </TooltipTrigger>
          <TooltipContent>Copy (Cmd/Ctrl+C)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!canPaste}
                focusableWhenDisabled
                aria-label="Paste clips"
                onClick={paste}
              />
            }
          >
            <ClipboardPaste size={14} />
          </TooltipTrigger>
          <TooltipContent>Paste at playhead (Cmd/Ctrl+V)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!canDuplicate}
                focusableWhenDisabled
                aria-label="Duplicate clips"
                onClick={duplicate}
              />
            }
          >
            <CopyPlus size={14} />
          </TooltipTrigger>
          <TooltipContent>Duplicate (Cmd/Ctrl+D)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!canDelete}
                focusableWhenDisabled
                aria-label="Delete clips"
                onClick={deleteClips}
              />
            }
          >
            <Trash2 size={14} />
          </TooltipTrigger>
          <TooltipContent>Delete (Delete/Backspace)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!canSplit}
                focusableWhenDisabled
                aria-label="Split clips at playhead"
                onClick={split}
              />
            }
          >
            <Scissors size={14} />
          </TooltipTrigger>
          <TooltipContent>Split at playhead (Cmd/Ctrl+E)</TooltipContent>
        </Tooltip>
      </div>
    </>
  );
}
