"use client";

import type { ReactNode } from "react";
import {
  ARPEGGIO_DIRECTIONS,
  ARPEGGIO_SPEEDS,
  MAX_ARPEGGIO_OCTAVES,
  STRUM_DIRECTIONS,
  type ArpeggioDirection,
  type Strum,
} from "@composer/song";
import { SNAP_GRIDS } from "@composer/song/snap-grid";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";
import { SelectField } from "@composer/ui/components/select-field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import type { ChordTools } from "@/hooks/useChordTools";
import { PercentSlider } from "./PercentSlider";

const ARPEGGIO_DIRECTION_LABELS: Record<ArpeggioDirection, string> = {
  up: "Up",
  down: "Down",
  upDown: "Up and down",
  random: "Random",
};

const STRUM_DIRECTION_LABELS: Record<Strum["direction"], string> = {
  up: "Low to high",
  down: "High to low",
};

const OCTAVES = Array.from({ length: MAX_ARPEGGIO_OCTAVES }, (_, index) => index + 1);

type ChordControlProps = { noteLabel: string; tools: ChordTools };

/** A button that edits the selected chords at once, and opens the settings to try others. */
function ChordPopover({
  action,
  noteLabel,
  hint,
  onStart,
  children,
}: {
  action: string;
  noteLabel: string;
  hint: string;
  onStart: () => void;
  children: ReactNode;
}) {
  return (
    <Popover onOpenChange={(isOpen) => isOpen && onStart()}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              variant="quiet"
              size="caption"
              aria-label={`${action} ${noteLabel}`}
            />
          }
        >
          {action}
        </TooltipTrigger>
        <TooltipContent side="bottom">{hint}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-64">
        <div className="flex flex-col gap-3">
          <PopoverTitle>{action}</PopoverTitle>
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Choice<Value extends string | number>({
  label,
  name,
  value,
  options,
  onChange,
}: {
  label: string;
  /** What a screen reader calls it. */
  name: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
      <SelectField
        className="flex-1"
        size="sm"
        aria-label={name}
        value={value}
        onValueChange={(next) => {
          const chosen = options.find((option) => String(option.value) === next);
          if (chosen) onChange(chosen.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectField>
    </div>
  );
}

export function ArpeggiateControl({ noteLabel, tools }: ChordControlProps) {
  const { arpeggiate } = tools.edits;
  return (
    <ChordPopover
      action="Arpeggiate"
      noteLabel={noteLabel}
      hint="Play the notes of each chord one after another"
      onStart={() => tools.start("arpeggiate")}
    >
      <Choice
        label="Direction"
        name="Arpeggio direction"
        value={arpeggiate.direction}
        options={ARPEGGIO_DIRECTIONS.map((value) => ({
          value,
          label: ARPEGGIO_DIRECTION_LABELS[value],
        }))}
        onChange={(direction) => tools.adjust({ ...arpeggiate, direction })}
      />
      <Choice
        label="Speed"
        name="Arpeggio speed"
        value={arpeggiate.speed}
        options={ARPEGGIO_SPEEDS.map((value) => ({ value, label: SNAP_GRIDS[value].label }))}
        onChange={(speed) => tools.adjust({ ...arpeggiate, speed })}
      />
      <Choice
        label="Octaves"
        name="Arpeggio octaves"
        value={arpeggiate.octaves}
        options={OCTAVES.map((value) => ({ value, label: String(value) }))}
        onChange={(octaves) => tools.adjust({ ...arpeggiate, octaves })}
      />
    </ChordPopover>
  );
}

export function StrumControl({ noteLabel, tools }: ChordControlProps) {
  const { strum } = tools.edits;
  return (
    <ChordPopover
      action="Strum"
      noteLabel={noteLabel}
      hint="Spread the notes of each chord, like on a guitar"
      onStart={() => tools.start("strum")}
    >
      <Choice
        label="Direction"
        name="Strum direction"
        value={strum.direction}
        options={STRUM_DIRECTIONS.map((value) => ({
          value,
          label: STRUM_DIRECTION_LABELS[value],
        }))}
        onChange={(direction) => tools.adjust({ ...strum, direction })}
      />
      <PercentSlider
        label="Amount"
        name="Strum amount"
        value={strum.amount}
        onChange={(amount) => tools.adjust({ ...strum, amount })}
      />
    </ChordPopover>
  );
}
