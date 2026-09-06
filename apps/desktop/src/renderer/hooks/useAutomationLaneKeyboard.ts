"use client";

import { useCallback } from "react";
import type { StoreAction, Track } from "@/lib/project";
import type { TrackAutomationTargetV11 } from "@composer/desktop/shared/automation-targets";
import { getAutomationTargetSpec, clampAutomationTargetValue } from "@composer/desktop/shared/automation-targets";
import {
  computeBoundedGroupBeatDelta,
  getAutomationLane,
} from "@composer/desktop/shared/track-automation";
import { snapBeatForMode, snapBeatsForMode, type SnapMode } from "@/lib/editor/clip-edit";
import {
  clearAutomationPointSelection,
  getActiveAutomationLaneUi,
  toggleAutomationPointSelection,
} from "@/lib/editor/automation-lane-ui-store";

type UseAutomationLaneKeyboardInput = {
  track: Track;
  target: TrackAutomationTargetV11;
  dispatch: (action: StoreAction) => void;
  snapMode: SnapMode;
  beatsPerBar: number;
  maxBeat: number;
  selectedPointIds: readonly string[];
  disabled?: boolean;
  onCancelDrag?: () => void;
};

function dispatchBatchMoves(
  input: UseAutomationLaneKeyboardInput,
  moves: { pointId: string; beat: number; value: number }[],
): boolean {
  if (moves.length === 0) return false;
  input.dispatch({
    type: "MOVE_TRACK_AUTOMATION_POINTS",
    trackId: input.track.id,
    target: input.target,
    moves,
  });
  return true;
}

export function useAutomationLaneKeyboard(input: UseAutomationLaneKeyboardInput) {
  const nudgeBeat = useCallback(
    (deltaSteps: number) => {
      if (input.disabled || input.selectedPointIds.length === 0) return false;
      const lane = getAutomationLane(input.track.automation, input.target);
      if (!lane) return false;
      const snap = snapBeatsForMode(input.snapMode, input.beatsPerBar) ?? 0.25;
      const selected = input.selectedPointIds
        .map((pointId) => lane.points.find((candidate) => candidate.id === pointId))
        .filter((point): point is NonNullable<typeof point> => point !== undefined);
      if (selected.length === 0) return false;

      const requestedDelta = deltaSteps * snap;
      const boundedDelta = computeBoundedGroupBeatDelta(
        selected.map((point) => point.beat),
        requestedDelta,
        input.maxBeat,
      );
      if (Math.abs(boundedDelta) <= 1e-9) return false;

      const moves = selected
        .map((point) => ({
          pointId: point.id,
          beat: snapBeatForMode(
            point.beat + boundedDelta,
            input.snapMode,
            input.beatsPerBar,
          ),
          value: point.value,
        }))
        .filter((move) => {
          const original = selected.find((point) => point.id === move.pointId);
          return original && Math.abs(original.beat - move.beat) > 1e-9;
        });

      return dispatchBatchMoves(input, moves);
    },
    [input],
  );

  const nudgeValue = useCallback(
    (direction: 1 | -1, multiplier = 1) => {
      if (input.disabled || input.selectedPointIds.length === 0) return false;
      const spec = getAutomationTargetSpec(input.target);
      if (!spec) return false;
      const lane = getAutomationLane(input.track.automation, input.target);
      if (!lane) return false;
      const delta = spec.step * multiplier * direction;
      const moves = input.selectedPointIds
        .map((pointId) => lane.points.find((candidate) => candidate.id === pointId))
        .filter((point): point is NonNullable<typeof point> => point !== undefined)
        .map((point) => {
          const nextValue = clampAutomationTargetValue(input.target, point.value + delta);
          return {
            pointId: point.id,
            beat: point.beat,
            value: nextValue,
          };
        })
        .filter((move) => {
          const original = lane.points.find((point) => point.id === move.pointId);
          return original && Math.abs(original.value - move.value) > 1e-9;
        });

      return dispatchBatchMoves(input, moves);
    },
    [input],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      const active = getActiveAutomationLaneUi();
      if (!active || active.trackId !== input.track.id || active.target !== input.target) {
        return;
      }

      if (event.key === "Escape") {
        if (input.onCancelDrag) {
          input.onCancelDrag();
        }
        clearAutomationPointSelection();
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      if (input.disabled) return;

      const shift = event.shiftKey ? 4 : 1;

      if (event.key === "Delete" || event.key === "Backspace") {
        if (input.selectedPointIds.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        input.dispatch({
          type: "DELETE_TRACK_AUTOMATION_POINTS",
          trackId: input.track.id,
          target: input.target,
          pointIds: [...input.selectedPointIds],
        });
        clearAutomationPointSelection();
        return;
      }

      if (event.key === "ArrowLeft") {
        if (nudgeBeat(-shift)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key === "ArrowRight") {
        if (nudgeBeat(shift)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key === "ArrowUp") {
        if (nudgeValue(1, shift)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key === "ArrowDown") {
        if (nudgeValue(-1, shift)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key === "Home" && input.selectedPointIds.length >= 1) {
        const lane = getAutomationLane(input.track.automation, input.target);
        const moves = input.selectedPointIds
          .map((pointId) => lane?.points.find((candidate) => candidate.id === pointId))
          .filter((point): point is NonNullable<typeof point> => point !== undefined)
          .map((point) => ({ pointId: point.id, beat: 0, value: point.value }))
          .filter((move) => {
            const original = lane?.points.find((point) => point.id === move.pointId);
            return original && Math.abs(original.beat) > 1e-9;
          });
        if (dispatchBatchMoves(input, moves)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key === "End" && input.selectedPointIds.length >= 1) {
        const lane = getAutomationLane(input.track.automation, input.target);
        const moves = input.selectedPointIds
          .map((pointId) => lane?.points.find((candidate) => candidate.id === pointId))
          .filter((point): point is NonNullable<typeof point> => point !== undefined)
          .map((point) => ({
            pointId: point.id,
            beat: input.maxBeat,
            value: point.value,
          }))
          .filter((move) => {
            const original = lane?.points.find((point) => point.id === move.pointId);
            return original && Math.abs(original.beat - input.maxBeat) > 1e-9;
          });
        if (dispatchBatchMoves(input, moves)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    },
    [input, nudgeBeat, nudgeValue],
  );

  const handlePointKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>, pointId: string) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        toggleAutomationPointSelection(pointId, event.shiftKey);
      }
    },
    [],
  );

  return { handleKeyDown, handlePointKeyDown };
}
