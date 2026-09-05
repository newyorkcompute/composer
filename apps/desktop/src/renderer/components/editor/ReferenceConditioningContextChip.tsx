"use client";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";

function formatBarRange(startBar: number, endBar: number): string {
  return `Bars ${startBar + 1}–${endBar}`;
}

interface ReferenceConditioningContextChipProps {
  target: AudioReferenceConditioningTarget;
  clipName?: string | null;
  onClear: () => void;
}

export function ReferenceConditioningContextChip({
  target,
  clipName,
  onClear,
}: ReferenceConditioningContextChipProps) {
  return (
    <Badge
      variant="outline"
      className="editor-composer-chip gap-1 pr-1"
      data-context-kind="audio"
      data-context-role="reference-conditioning"
    >
      <span>
        Audio reference · {clipName ?? "selected clip"} ·{" "}
        {formatBarRange(target.barRange.startBar, target.barRange.endBar)}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="size-4 shrink-0"
        onClick={onClear}
        aria-label="Clear audio reference conditioning context"
      >
        <X size={10} />
      </Button>
    </Badge>
  );
}
