"use client";

import { SlidersHorizontal } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@composer/ui/components/tooltip";
import type { QuantizeFeel } from "@/lib/editor/piano-roll-note-edit";
import { SNAP_GRIDS, type SnapMode } from "@composer/song/snap-grid";
import { PercentSlider } from "./PercentSlider";

export type QuantizeControlsProps = {
  noteLabel: string;
  snapMode: SnapMode;
  feel: QuantizeFeel;
  onFeelChange: (feel: QuantizeFeel) => void;
  onQuantize: () => void;
};

export function QuantizeControls({
  noteLabel,
  snapMode,
  feel,
  onFeelChange,
  onQuantize,
}: QuantizeControlsProps) {
  const { label: gridLabel, canSwing } = SNAP_GRIDS[snapMode];
  const isSnapOff = snapMode === "off";

  return (
    <div className="flex items-center">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="quiet"
              size="caption"
              onClick={onQuantize}
              disabled={isSnapOff}
              focusableWhenDisabled
              aria-label={`Quantize ${noteLabel} to ${gridLabel}`}
            />
          }
        >
          Quantize
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {isSnapOff
            ? "Enable snap to quantize selected notes"
            : `Quantize selected notes to ${gridLabel}`}
        </TooltipContent>
      </Tooltip>
      <Popover>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                variant="quiet"
                size="icon-quiet"
                aria-label="Quantize strength and swing"
              />
            }
          >
            <SlidersHorizontal size={12} />
          </TooltipTrigger>
          <TooltipContent side="bottom">Quantize strength and swing</TooltipContent>
        </Tooltip>
        <PopoverContent align="end" className="w-64">
          <div className="flex flex-col gap-3">
            <PopoverTitle>Quantize feel</PopoverTitle>
            <PercentSlider
              label="Strength"
              name="Quantize strength"
              value={feel.strength}
              onChange={(strength) => onFeelChange({ ...feel, strength })}
            />
            <PercentSlider
              label="Swing"
              name="Quantize swing"
              value={feel.swing}
              disabled={!canSwing}
              onChange={(swing) => onFeelChange({ ...feel, swing })}
            />
            <p className="text-xs text-muted-foreground">
              {canSwing
                ? "Lower strength keeps more of your timing. Full swing is a triplet feel."
                : "Lower strength keeps more of your timing. Swing needs a 1/8, 1/16 or 1/32 snap grid."}
            </p>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
