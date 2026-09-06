"use client";

import { useCallback, useRef, useState } from "react";
import type { StoreAction, Track } from "@/lib/project";
import type { TrackAutomationTargetV11 } from "@composer/desktop/shared/automation-targets";
import { getAutomationLane } from "@composer/desktop/shared/track-automation";
import type { SnapMode } from "@/lib/editor/clip-edit";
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
  track: Track;
  target: TrackAutomationTargetV11;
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

  const cancelDrag = useCallback(() => {
    releasePointerCaptureSafe(captureTargetRef.current, pointerIdRef.current);
    captureTargetRef.current = null;
    draftRef.current = null;
    setDraft(null);
    pointerIdRef.current = null;
  }, []);

  const beginDrag = useCallback(
    (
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
    },
    [input.disabled],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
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
    },
    [input.beatsPerBar, input.laneRef, input.maxBeat, input.pixelsPerBeat, input.snapMode, input.target],
  );

  const commitDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (pointerIdRef.current !== event.pointerId) return;
      const moving = draftRef.current;
      releasePointerCaptureSafe(event.currentTarget, event.pointerId);
      captureTargetRef.current = null;
      draftRef.current = null;
      setDraft(null);
      pointerIdRef.current = null;
      if (!moving || input.disabled) return;
      const lane = getAutomationLane(input.track.automation, input.target);
      const original = lane?.points.find((point) => point.id === moving.pointId);
      if (!original) return;
      if (
        Math.abs(original.beat - moving.beat) <= 1e-9 &&
        Math.abs(original.value - moving.value) <= 1e-6
      ) {
        return;
      }
      input.dispatch({
        type: "MOVE_TRACK_AUTOMATION_POINT",
        trackId: input.track.id,
        target: input.target,
        pointId: moving.pointId,
        beat: moving.beat,
        value: moving.value,
      });
    },
    [input],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      commitDrag(event);
    },
    [commitDrag],
  );

  const handlePointerCancel = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (pointerIdRef.current !== event.pointerId) return;
      cancelDrag();
    },
    [cancelDrag],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape" && draftRef.current) {
        event.preventDefault();
        event.stopPropagation();
        cancelDrag();
      }
    },
    [cancelDrag],
  );

  return {
    draft,
    beginDrag,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleKeyDown,
    cancelDrag,
  };
}
