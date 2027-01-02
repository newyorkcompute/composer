"use client";

import {
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ClipEdgeHandle } from "@/components/ui/editor-chrome";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@composer/ui/components/tooltip";

export type ClipEdgeSliderConfig = {
  bounds: { min: number; max: number; now: number };
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
};

export type ClipBlockRightEdgeHandlesProps = {
  trimAction: "content-end" | "trim-end";
  isDragging: boolean;
  onClipPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  loopSlider?: ClipEdgeSliderConfig | null;
  trimSlider?: ClipEdgeSliderConfig | null;
};

export function ClipBlockRightEdgeHandles({
  trimAction,
  isDragging,
  onClipPointerDown,
  loopSlider,
  trimSlider,
}: ClipBlockRightEdgeHandlesProps) {
  const [openZone, setOpenZone] = useState<"loop" | "trim" | null>(null);
  // Most clips never show their tooltips, and a song has hundreds of clips.
  const [needsTooltips, setNeedsTooltips] = useState(false);
  const prepareTooltips = () => setNeedsTooltips(true);

  return (
    <>
      <Tooltip
        open={!isDragging && openZone === "loop"}
        onOpenChange={(nextOpen) =>
          setOpenZone((prev) =>
            nextOpen ? "loop" : prev === "loop" ? null : prev,
          )
        }
      >
        <TooltipTrigger
          render={
            <ClipEdgeHandle
              zone="loop"
              data-clip-action="loop-end"
              data-edge-zone="top-right"
              onPointerEnter={prepareTooltips}
              onFocus={prepareTooltips}
              onPointerDown={onClipPointerDown}
              onKeyDown={loopSlider?.onKeyDown}
              role={loopSlider ? "slider" : undefined}
              tabIndex={loopSlider ? 0 : undefined}
              aria-label="Loop or repeat clip"
              aria-orientation={loopSlider ? "horizontal" : undefined}
              aria-valuemin={loopSlider?.bounds.min}
              aria-valuemax={loopSlider?.bounds.max}
              aria-valuenow={loopSlider?.bounds.now}
              aria-valuetext={
                loopSlider ? `${loopSlider.bounds.now.toFixed(2)} beats` : undefined
              }
              title=""
            />
          }
        >
          <svg
            className="editor-clip-edge-handle-icon"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M9.4 6.9A3.5 3.5 0 1 1 8.7 3.7L9.3 4.2M9.3 1.9V4.3H6.9"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </TooltipTrigger>
        {needsTooltips && (
          <TooltipContent side="right" sideOffset={6}>
            Loop / repeat
          </TooltipContent>
        )}
      </Tooltip>

      <Tooltip
        open={!isDragging && openZone === "trim"}
        onOpenChange={(nextOpen) =>
          setOpenZone((prev) =>
            nextOpen ? "trim" : prev === "trim" ? null : prev,
          )
        }
      >
        <TooltipTrigger
          render={
            <ClipEdgeHandle
              zone="trim"
              data-clip-action={trimAction}
              data-edge-zone="bottom-right"
              onPointerEnter={prepareTooltips}
              onFocus={prepareTooltips}
              onPointerDown={onClipPointerDown}
              onKeyDown={trimSlider?.onKeyDown}
              role={trimSlider ? "slider" : undefined}
              tabIndex={trimSlider ? 0 : undefined}
              aria-label="Trim or extend clip"
              aria-orientation={trimSlider ? "horizontal" : undefined}
              aria-valuemin={trimSlider?.bounds.min}
              aria-valuemax={trimSlider?.bounds.max}
              aria-valuenow={trimSlider?.bounds.now}
              aria-valuetext={
                trimSlider ? `${trimSlider.bounds.now.toFixed(2)} beats` : undefined
              }
              title=""
            />
          }
        />
        {needsTooltips && (
          <TooltipContent side="right" sideOffset={6}>
            Trim / extend
          </TooltipContent>
        )}
      </Tooltip>
    </>
  );
}
