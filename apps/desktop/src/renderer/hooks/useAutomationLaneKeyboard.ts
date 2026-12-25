"use client";

import { useCallback } from "react";
import type { StoreAction, Track } from "@composer/song";
import type { TrackAutomationTarget } from "@composer/song/automation-targets";
import { nudgeAutomationValue } from "@composer/song/automation-targets";
import {
  computeBoundedGroupBeatDelta,
  getAutomationLane,
} from "@composer/song/track-automation";
import { snapBeatForMode, snapBeatsForMode, type SnapMode } from "@composer/song/clip-edit";
import {
  clearAutomationPointSelection,
  getActiveAutomationLaneUi,
  toggleAutomationPointSelection,
} from "@/lib/editor/automation-lane-ui-store";

type UseAutomationLaneKeyboardInput = {
  track: Track;
  target: TrackAutomationTarget;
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
  /** Moves the selected points together, so that none lands on another. */
  const movePoints = useCallback(
    (resolveDelta: (firstBeat: number) => number) => {
      if (input.disabled) return false;
      const lane = getAutomationLane(input.track.automation, input.target);
      const selectedIds = new Set(input.selectedPointIds);
      const selected = lane?.points.filter(({ id }) => selectedIds.has(id)) ?? [];
      if (selected.length === 0) return false;

      const beats = selected.map(({ beat }) => beat);
      const delta = computeBoundedGroupBeatDelta(
        beats,
        resolveDelta(Math.min(...beats)),
        input.maxBeat,
      );
      if (delta === 0) return false;
      return dispatchBatchMoves(
        input,
        selected.map(({ id, beat, value }) => ({ pointId: id, beat: beat + delta, value })),
      );
    },
    [input],
  );

  const nudgeBeat = useCallback(
    (deltaSteps: number) => {
      const { snapMode, beatsPerBar } = input;
      const step = deltaSteps * (snapBeatsForMode(snapMode, beatsPerBar) ?? 0.25);
      return movePoints(
        (firstBeat) => snapBeatForMode(firstBeat + step, snapMode, beatsPerBar) - firstBeat,
      );
    },
    [input, movePoints],
  );

  const nudgeValue = useCallback(
    (direction: 1 | -1, multiplier = 1) => {
      if (input.disabled || input.selectedPointIds.length === 0) return false;
      const lane = getAutomationLane(input.track.automation, input.target);
      if (!lane) return false;
      const moves = input.selectedPointIds
        .map((pointId) => lane.points.find((candidate) => candidate.id === pointId))
        .filter((point): point is NonNullable<typeof point> => point !== undefined)
        .map((point) => {
          const nextValue = nudgeAutomationValue(
            input.target,
            point.value,
            multiplier * direction,
          );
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
      if (event.key === "Home" || event.key === "End") {
        const delta = event.key === "Home" ? -input.maxBeat : input.maxBeat;
        if (movePoints(() => delta)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    },
    [input, movePoints, nudgeBeat, nudgeValue],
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
