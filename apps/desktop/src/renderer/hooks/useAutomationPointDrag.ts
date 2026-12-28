"use client";

import { useRef, useState } from "react";
import type { AutomationChannel, StoreAction } from "@composer/song";
import type { TrackAutomationTarget } from "@composer/song/automation-targets";
import { getAutomationLane } from "@composer/song/track-automation";
import type { SnapMode } from "@composer/song/clip-edit";
import {
  beatFromLaneElementPointer,
  valueFromLaneY,
} from "@/lib/editor/automation-lane-coords";

export type AutomationPointDragDraft = {
  pointId: string;
  beat: number;
  value: number;
};

type UseAutomationPointDragInput = {
  channel: AutomationChannel;
  target: TrackAutomationTarget;
  dispatch: (action: StoreAction) => void;
  pixelsPerBeat: number;
  snapMode: SnapMode;
  beatsPerBar: number;
  maxBeat: number;
  laneRef: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
};

function releasePointerCaptureSafe(
  target: EventTarget | null,
  pointerId: number | null,
): void {
  if (pointerId === null || !(target instanceof Element)) return;
  try {
    if (target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore release failures from lost capture.
  }
}

export function useAutomationPointDrag(input: UseAutomationPointDragInput) {
  const [draft, setDraft] = useState<AutomationPointDragDraft | null>(null);
  const draftRef = useRef<AutomationPointDragDraft | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const captureTargetRef = useRef<EventTarget | null>(null);

  const cancelDrag = () => {
    releasePointerCaptureSafe(captureTargetRef.current, pointerIdRef.current);
    captureTargetRef.current = null;
    draftRef.current = null;
    setDraft(null);
    pointerIdRef.current = null;
  };

  const beginDrag = (
    event: React.PointerEvent<HTMLElement>,
    pointId: string,
    beat: number,
    value: number,
  ) => {
    if (input.disabled) return;
    event.stopPropagation();
    event.preventDefault();
    pointerIdRef.current = event.pointerId;
    captureTargetRef.current = event.currentTarget;
    event.currentTarget.setPointerCapture(event.pointerId);
    const initial = { pointId, beat, value };
    draftRef.current = initial;
    setDraft(initial);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (pointerIdRef.current !== event.pointerId || !draftRef.current) return;
    const lane = input.laneRef.current;
    if (!lane) return;
    const laneRect = lane.getBoundingClientRect();
    const beat = beatFromLaneElementPointer({
      event,
      element: lane,
      pixelsPerBeat: input.pixelsPerBeat,
      snapMode: input.snapMode,
      beatsPerBar: input.beatsPerBar,
      maxBeat: input.maxBeat,
    });
    const value = valueFromLaneY(event.clientY, laneRect.top, laneRect.height, input.target);
    const next = { ...draftRef.current, beat, value };
    draftRef.current = next;
    setDraft(next);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    const moving = draftRef.current;
    releasePointerCaptureSafe(event.currentTarget, event.pointerId);
    captureTargetRef.current = null;
    draftRef.current = null;
    setDraft(null);
    pointerIdRef.current = null;
    if (!moving || input.disabled) return;
    const lane = getAutomationLane(input.channel.automation, input.target);
    const original = lane?.points.find((point) => point.id === moving.pointId);
    if (!original) return;
    if (
      Math.abs(original.beat - moving.beat) <= 1e-9 &&
      Math.abs(original.value - moving.value) <= 1e-6
    ) {
      return;
    }
    input.dispatch({
      type: "MOVE_TRACK_AUTOMATION_POINTS",
      channelId: input.channel.id,
      target: input.target,
      moves: [{ pointId: moving.pointId, beat: moving.beat, value: moving.value }],
    });
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    cancelDrag();
  };

  return {
    draft,
    beginDrag,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    cancelDrag,
  };
}
