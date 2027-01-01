"use client";

import { useRef, useState } from "react";
import { clampStepVelocity, NEW_HIT_VELOCITY, type DrumRow, type StepEdit } from "@/lib/editor/drum-steps";
import { MIDI_VELOCITY_MAX } from "@/lib/music/validation";

/** How far the pointer goes up or down before it sets the loudness instead of drawing. */
const LOUDNESS_THRESHOLD_PX = 6;
/** Height of a drag from silent to full loudness. */
const LOUDNESS_RANGE_PX = 90;

type Gesture = {
  pointerId: number;
  row: DrumRow;
  firstStep: number;
  lastStep: number;
  startY: number;
  /** Zero when the press began on an empty step. */
  velocityBefore: number;
  edit: StepEdit;
  hasMoved: boolean;
};

/** What a press does to a step that has a hit: nothing until it moves or ends. */
function restingEdit(row: DrumRow, velocity: number): StepEdit {
  return { row, steps: [], kind: "loudness", velocity };
}

function stepsBetween(from: number, to: number): number[] {
  const direction = Math.sign(to - from);
  return Array.from({ length: Math.abs(to - from) }, (_, index) => from + direction * (index + 1));
}

/**
 * Drawing on the step grid. A click adds or removes a hit, a drag across draws or
 * erases along the row, and a drag up or down sets how loud the first step is.
 */
export function useStepGestures({
  rows,
  velocityAt,
  stepAtClientX,
  onCommit,
  onHit,
}: {
  rows: readonly DrumRow[];
  velocityAt: (row: DrumRow, step: number) => number;
  stepAtClientX: (clientX: number) => number;
  /** Once for each gesture, so that it is undone in one go. */
  onCommit: (edit: StepEdit) => void;
  onHit: (pitch: number, velocity: number) => void;
}) {
  const gestureRef = useRef<Gesture | null>(null);
  /** What the gesture in progress would change, to draw it before it is committed. */
  const [pendingEdit, setPendingEdit] = useState<StepEdit | null>(null);

  const update = (gesture: Gesture, edit: StepEdit) => {
    gestureRef.current = { ...gesture, edit, hasMoved: true };
    setPendingEdit(edit);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || gestureRef.current) return;
    const cell = (event.target as Element).closest<HTMLElement>("[data-step]");
    const row = rows.find(({ pitch }) => pitch === Number(cell?.dataset.pitch));
    if (!cell || !row) return;
    const step = Number(cell.dataset.step);
    const velocityBefore = velocityAt(row, step);
    const edit: StepEdit = velocityBefore
      ? restingEdit(row, velocityBefore)
      : { row, steps: [step], kind: "draw", velocity: NEW_HIT_VELOCITY };
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = {
      pointerId: event.pointerId,
      row,
      firstStep: step,
      lastStep: step,
      startY: event.clientY,
      velocityBefore,
      edit,
      hasMoved: false,
    };
    setPendingEdit(edit);
    if (!velocityBefore) onHit(row.pitch, NEW_HIT_VELOCITY);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pointerId !== event.pointerId) return;
    const { row, firstStep, lastStep, edit, velocityBefore } = gesture;
    const step = stepAtClientX(event.clientX);
    const rise = gesture.startY - event.clientY;
    const isLoudness = edit.kind === "loudness" && edit.steps.length > 0;
    const startsLoudness =
      lastStep === firstStep && step === firstStep && Math.abs(rise) > LOUDNESS_THRESHOLD_PX;
    if (isLoudness || (startsLoudness && edit.steps.length <= 1 && edit.kind !== "erase")) {
      const change = ((rise - Math.sign(rise) * LOUDNESS_THRESHOLD_PX) / LOUDNESS_RANGE_PX) * MIDI_VELOCITY_MAX;
      const velocity = clampStepVelocity((velocityBefore || NEW_HIT_VELOCITY) + change);
      // A new hit is still one that has to be added, only softer or louder.
      const kind = velocityBefore ? "loudness" : "draw";
      update(gesture, { row, steps: [firstStep], kind, velocity });
      return;
    }
    if (step === lastStep) return;
    const kind = velocityBefore ? "erase" : "draw";
    const from = edit.kind === kind ? edit.steps : [firstStep];
    const steps = [...new Set([...from, ...stepsBetween(lastStep, step)])];
    update({ ...gesture, lastStep: step }, { row, steps, kind, velocity: edit.velocity });
  };

  const onPointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    setPendingEdit(null);
    const { row, firstStep, velocityBefore, edit, hasMoved } = gesture;
    if (velocityBefore && !hasMoved) {
      onCommit({ row, steps: [firstStep], kind: "erase", velocity: 0 });
      return;
    }
    onCommit(edit);
    if (edit.steps.length === 1 && hasMoved && edit.kind !== "erase") onHit(row.pitch, edit.velocity);
  };

  const onPointerCancel = (event: React.PointerEvent<HTMLElement>) => {
    if (gestureRef.current?.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    setPendingEdit(null);
  };

  return {
    pendingEdit,
    gridProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  };
}
