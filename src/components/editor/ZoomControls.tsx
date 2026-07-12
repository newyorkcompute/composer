"use client";

import type { ReactNode } from "react";
import {
  ArrowDownUp,
  ArrowLeftRight,
  Minus,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Separator } from "@/components/ui/separator";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";

const GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms track height";

function ZoomGroup({
  label,
  icon,
  percent,
  onZoomIn,
  onZoomOut,
  onReset,
  tooltip,
}: {
  label: string;
  icon: ReactNode;
  percent: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  tooltip: string;
}) {
  return (
    <div
      className="flex items-center gap-0.5"
      role="group"
      aria-label={label}
    >
      <span className="mr-1 text-muted-foreground" aria-hidden>
        {icon}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onZoomOut}
            aria-label={`Zoom out ${label.toLowerCase()}`}
          >
            <Minus size={12} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-w-10 px-1 font-mono text-[10px] text-muted-foreground tabular-nums"
            onClick={onReset}
            aria-label={`Reset ${label.toLowerCase()} zoom, currently ${percent} percent`}
          >
            <span aria-live="polite">{percent}%</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Reset {label.toLowerCase()} zoom to 100%</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onZoomIn}
            aria-label={`Zoom in ${label.toLowerCase()}`}
          >
            <Plus size={12} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </div>
  );
}

export function ZoomControls() {
  const {
    horizontalZoomPercent,
    verticalZoomPercent,
    zoomHorizontal,
    zoomVertical,
    resetHorizontalZoom,
    resetVerticalZoom,
  } = useArrangementZoom();

  return (
    <>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ZoomGroup
        label="Time"
        icon={<ArrowLeftRight size={12} />}
        percent={horizontalZoomPercent}
        onZoomIn={() => zoomHorizontal("in")}
        onZoomOut={() => zoomHorizontal("out")}
        onReset={resetHorizontalZoom}
        tooltip={`Time zoom · ${GESTURE_HELP}`}
      />
      <ZoomGroup
        label="Track height"
        icon={<ArrowDownUp size={12} />}
        percent={verticalZoomPercent}
        onZoomIn={() => zoomVertical("in")}
        onZoomOut={() => zoomVertical("out")}
        onReset={resetVerticalZoom}
        tooltip={`Track height zoom · ${GESTURE_HELP}`}
      />
    </>
  );
}
