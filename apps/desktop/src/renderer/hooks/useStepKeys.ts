import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { clampStepVelocity, type DrumRow, type StepEdit } from "@/lib/editor/drum-steps";
import { MIDI_VELOCITY_MAX } from "@/lib/music/validation";

/** What one press of Shift and an arrow key changes. */
const LOUDNESS_KEY_STEP = MIDI_VELOCITY_MAX / 10;

const ARROWS: Record<string, { rows: number; steps: number }> = {
  ArrowUp: { rows: -1, steps: 0 },
  ArrowDown: { rows: 1, steps: 0 },
  ArrowLeft: { rows: 0, steps: -1 },
  ArrowRight: { rows: 0, steps: 1 },
};

/** Arrow keys move between steps, and with Shift they change how loud a hit is. */
export function useStepKeys({
  gridRef,
  rows,
  stepCount,
  velocityAt,
  onCommit,
}: {
  gridRef: RefObject<HTMLElement | null>;
  rows: readonly DrumRow[];
  stepCount: number;
  velocityAt: (row: DrumRow, step: number) => number;
  onCommit: (edit: StepEdit, joinsLastEdit: boolean) => void;
}) {
  const [focusCell, setFocusCell] = useState({ pitch: 36, step: 0 });
  const takesFocusRef = useRef(false);

  useEffect(() => {
    if (!takesFocusRef.current) return;
    takesFocusRef.current = false;
    const { pitch, step } = focusCell;
    const cell = gridRef.current?.querySelector<HTMLElement>(
      `[data-pitch="${pitch}"][data-step="${step}"]`,
    );
    cell?.focus();
  }, [focusCell, gridRef]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const arrow = ARROWS[event.key];
    const cell = (event.target as Element).closest<HTMLElement>("[data-step]");
    if (!arrow || !cell || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const rowIndex = rows.findIndex(({ pitch }) => pitch === Number(cell.dataset.pitch));
    const row = rows[rowIndex];
    const step = Number(cell.dataset.step);
    if (!row) return;
    if (event.shiftKey) {
      const before = velocityAt(row, step);
      if (!before || !arrow.rows) return;
      const velocity = clampStepVelocity(before - arrow.rows * LOUDNESS_KEY_STEP);
      onCommit({ row, steps: [step], kind: "loudness", velocity }, event.repeat);
      return;
    }
    const nextRow = rows[Math.min(rows.length - 1, Math.max(0, rowIndex + arrow.rows))] ?? row;
    takesFocusRef.current = true;
    setFocusCell({
      pitch: nextRow.pitch,
      step: Math.min(stepCount - 1, Math.max(0, step + arrow.steps)),
    });
  };

  return {
    /** The one step that Tab reaches. */
    focusRow: rows.find(({ pitch }) => pitch === focusCell.pitch) ?? rows[0],
    focusStep: Math.min(focusCell.step, stepCount - 1),
    onKeyDown,
  };
}
