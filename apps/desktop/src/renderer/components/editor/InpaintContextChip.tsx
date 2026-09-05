"use client";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";

function formatBarRange(startBar: number, endBar: number): string {
  return `Bars ${startBar + 1}–${endBar}`;
}

interface InpaintContextChipProps {
  target: AudioInpaintTarget;
  onClear: () => void;
}

export function InpaintContextChip({
  target,
  onClear,
}: InpaintContextChipProps) {
  return (
    <Badge
      variant="outline"
      className="editor-composer-chip gap-1 pr-1"
      data-context-kind="audio"
    >
      <span>
        Inpaint selection ·{" "}
        {formatBarRange(target.barRange.startBar, target.barRange.endBar)}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="size-4 shrink-0"
        onClick={onClear}
        aria-label="Clear inpaint selection context"
      >
        <X size={10} />
      </Button>
    </Badge>
  );
}
