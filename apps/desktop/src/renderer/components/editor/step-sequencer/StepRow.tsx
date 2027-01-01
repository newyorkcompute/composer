"use client";

import { Ellipsis } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { EditorButton } from "@/components/ui/editor-chrome";
import { loudnessPercent, type DrumRow } from "@/lib/editor/drum-steps";
import { cn } from "@composer/ui/lib/utils";

/** How a row can be filled: a hit on every so many steps. */
export type RowFill = { label: string; interval: number | null };

export function StepRow({
  row,
  velocities,
  steps,
  stepsPerBar,
  stepsPerBeat,
  focusableStep,
  fills,
  isEditable,
  isDropTarget,
  onPlay,
  onFill,
  onToggle,
}: {
  row: DrumRow;
  velocities: ReadonlyMap<number, number>;
  /** The steps in view. */
  steps: readonly number[];
  stepsPerBar: number;
  stepsPerBeat: number;
  /** The one step of the grid that Tab reaches, when it is in this row. */
  focusableStep: number | null;
  fills: readonly RowFill[];
  isEditable: boolean;
  isDropTarget: boolean;
  onPlay: () => void;
  onFill: (interval: number | null) => void;
  onToggle: (step: number) => void;
}) {
  return (
    <div className="editor-step-row" role="group" aria-label={row.name}>
      <div
        className={cn("editor-step-row-head", isDropTarget && "is-drop-target")}
        data-sample-pitch={row.pitch}
      >
        <EditorButton
          editor="step-row-name"
          title={row.name}
          aria-label={`Play ${row.name}`}
          onPointerDown={(event) => {
            if (event.button === 0) onPlay();
          }}
          // A press has already played it. Enter and Space click without one.
          onClick={(event) => {
            if (event.detail === 0) onPlay();
          }}
        >
          {row.name}
        </EditorButton>
        {isEditable && (
          <Menu>
            <MenuTrigger
              variant="quiet"
              size="icon-quiet"
              aria-label={`Fill or clear ${row.name}`}
            >
              <Ellipsis size={12} />
            </MenuTrigger>
            <MenuContent align="start" aria-label={`Fill or clear ${row.name}`}>
              {fills.map(({ label, interval }) => (
                <MenuItem key={label} value={label} compact onSelect={() => onFill(interval)}>
                  {label}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem value="clear" compact onSelect={() => onFill(null)}>
                Clear the row
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>
      {steps.map((step) => {
        const velocity = velocities.get(step) ?? 0;
        const place = `${row.name}, bar ${Math.floor(step / stepsPerBar) + 1}, step ${(step % stepsPerBar) + 1}`;
        return (
          // eslint-disable-next-line no-restricted-syntax -- a cell of the grid, drawn on by dragging
          <button
            key={step}
            type="button"
            data-pitch={row.pitch}
            data-step={step}
            tabIndex={step === focusableStep ? 0 : -1}
            aria-pressed={velocity > 0}
            aria-disabled={!isEditable}
            aria-label={velocity ? `${place}, ${loudnessPercent(velocity)}% loud` : place}
            className={cn(
              "editor-step",
              Math.floor((step % stepsPerBar) / stepsPerBeat) % 2 === 1 && "is-alternate",
            )}
            style={{ "--step-index": step, "--step-level": velocity / 127 }}
            onClick={(event) => {
              if (event.detail === 0 && isEditable) onToggle(step);
            }}
          >
            {velocity > 0 && <span className="editor-step-hit" />}
          </button>
        );
      })}
    </div>
  );
}
