"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  automationDisplayPolylineToPath,
  buildAutomationDisplayPolyline,
} from "@composer/desktop/shared/automation-display-path";
import {
  automationBaseValue,
  getAutomationTargetSpec,
  type TrackAutomationTarget,
} from "@composer/desktop/shared/automation-targets";
import {
  createAutomationPointId,
  findAutomationPointAtBeat,
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
} from "@composer/desktop/shared/track-automation";
import { beatToPx } from "@/lib/editor/zoom";
import {
  beatFromLaneElementPointer,
  laneYFromValue,
  valueFromLaneY,
} from "@/lib/editor/automation-lane-coords";
import {
  reconcileAutomationPointSelection,
  setAutomationPointSelection,
  toggleAutomationPointSelection,
} from "@/lib/editor/automation-lane-ui-store";
import { useAutomationPointDrag } from "@/hooks/useAutomationPointDrag";
import { useAutomationLaneKeyboard } from "@/hooks/useAutomationLaneKeyboard";
import type { StoreAction, Track } from "@/lib/project";
import type { SnapMode } from "@/lib/editor/clip-edit";
import { cn } from "@/lib/utils";

function stopLaneBubble(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

/** The room that the value above a point needs. Near an edge of the lane it moves aside. */
const POINT_VALUE_HEIGHT = 18;
const POINT_VALUE_WIDTH = 44;

type TrackAutomationLaneProps = {
  track: Track;
  target: TrackAutomationTarget;
  projectEndBeat: number;
  pixelsPerBeat: number;
  trackRowHeight: number;
  snapMode: SnapMode;
  beatsPerBar: number;
  dispatch: (action: StoreAction) => void;
  selectedPointIds: readonly string[];
};

export function TrackAutomationLane({
  track,
  target,
  projectEndBeat,
  pixelsPerBeat,
  trackRowHeight,
  snapMode,
  beatsPerBar,
  dispatch,
  selectedPointIds,
}: TrackAutomationLaneProps) {
  const laneRef = useRef<HTMLDivElement>(null);
  const [isEditingSurface, setIsEditingSurface] = useState(false);
  const lane = getAutomationLane(track.automation, target);
  const spec = getAutomationTargetSpec(target);
  const baseValue = automationBaseValue(track, target);
  const readOnly = track.locked;
  const enabled = lane?.enabled ?? true;
  const selectedPointIdSet = useMemo(
    () => new Set(selectedPointIds),
    [selectedPointIds],
  );

  useLayoutEffect(() => {
    reconcileAutomationPointSelection((lane?.points ?? []).map((point) => point.id));
  }, [lane?.points]);

  const {
    draft,
    beginDrag,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleKeyDown: handleDragKeyDown,
    cancelDrag,
  } = useAutomationPointDrag({
    track,
    target,
    dispatch,
    pixelsPerBeat,
    snapMode,
    beatsPerBar,
    maxBeat: projectEndBeat,
    laneRef,
    disabled: readOnly,
  });

  const { handleKeyDown, handlePointKeyDown } = useAutomationLaneKeyboard({
    track,
    target,
    dispatch,
    snapMode,
    beatsPerBar,
    maxBeat: projectEndBeat,
    selectedPointIds,
    disabled: readOnly,
    onCancelDrag: cancelDrag,
  });

  const displayPoints = useMemo(() => {
    const points = lane?.points ?? [];
    if (!draft) return points;
    return points.map((point) =>
      point.id === draft.pointId ? { ...point, beat: draft.beat, value: draft.value } : point,
    );
  }, [draft, lane?.points]);

  const displayLane = useMemo(() => {
    if (!lane) return lane;
    if (!draft) return lane;
    return { ...lane, points: displayPoints };
  }, [displayPoints, draft, lane]);

  const vertices = useMemo(
    () =>
      buildAutomationDisplayPolyline({
        lane: displayLane,
        baseValue,
        projectEndBeat,
        target,
      }),
    [baseValue, displayLane, projectEndBeat, target],
  );

  const pathD = useMemo(
    () =>
      automationDisplayPolylineToPath(vertices, (vertex) => ({
        x: beatToPx(vertex.beat, pixelsPerBeat),
        y: laneYFromValue(vertex.value, trackRowHeight, target),
      })),
    [pixelsPerBeat, target, trackRowHeight, vertices],
  );

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    stopLaneBubble(event);
    if (readOnly) return;
    const element = laneRef.current;
    if (!element) return;
    const beat = beatFromLaneElementPointer({
      event,
      element,
      pixelsPerBeat,
      snapMode,
      beatsPerBar,
      maxBeat: projectEndBeat,
    });
    const laneRect = element.getBoundingClientRect();
    const value = valueFromLaneY(event.clientY, laneRect.top, laneRect.height, target);
    const existing = findAutomationPointAtBeat(lane, beat);
    if (existing) {
      dispatch({
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        trackId: track.id,
        target,
        point: { id: existing.id, beat, value },
      });
      if (event.shiftKey) {
        toggleAutomationPointSelection(existing.id, true);
      } else {
        setAutomationPointSelection([existing.id]);
      }
      return;
    }
    if (lane && lane.points.length >= MAX_AUTOMATION_POINTS_PER_LANE) return;
    const id = createAutomationPointId();
    if (!id) return;
    dispatch({
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      trackId: track.id,
      target,
      point: { id, beat, value },
    });
    setAutomationPointSelection([id]);
  };

  const targetLabel = spec.label;
  const ariaLabel = `${track.name} ${targetLabel} automation lane`;

  return (
    <div
      ref={laneRef}
      className={cn(
        "editor-automation-lane",
        target === "track.volume" && "is-volume",
        target === "track.pan" && "is-pan",
        !enabled && "is-bypassed",
        isEditingSurface && "is-editing-surface",
      )}
      style={{ "--lane-height": `${trackRowHeight}px` }}
      role="group"
      aria-label={ariaLabel}
      aria-disabled={readOnly ? true : undefined}
      tabIndex={0}
      data-testid="automation-lane-overlay"
      onPointerDown={(event) => {
        stopLaneBubble(event);
        setIsEditingSurface(true);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onFocus={() => setIsEditingSurface(true)}
      onBlur={() => setIsEditingSurface(false)}
      onDoubleClick={handleDoubleClick}
      onKeyDown={(event) => {
        handleDragKeyDown(event);
        handleKeyDown(event);
      }}
      onContextMenu={stopLaneBubble}
    >
      <p className="editor-automation-lane-instructions">
        Double-click to add a point. Drag points to edit. Arrow keys nudge. Delete removes selected
        points.
      </p>
      <span className="editor-automation-lane-label" aria-hidden>
        {targetLabel}
      </span>
      <svg
        className="editor-automation-lane-path"
        width="100%"
        height={trackRowHeight}
        aria-hidden
      >
        <path d={pathD} className="editor-automation-lane-curve" />
      </svg>
      {displayPoints.map((point) => {
        const left = beatToPx(point.beat, pixelsPerBeat);
        const top = laneYFromValue(point.value, trackRowHeight, target);
        const selected = selectedPointIdSet.has(point.id);
        const formatted = spec.formatValue(point.value);
        return (
          // eslint-disable-next-line no-restricted-syntax -- dragged on the automation lane
          <button
            key={point.id}
            type="button"
            className={cn(
              "editor-automation-point",
              selected && "is-selected",
              top < POINT_VALUE_HEIGHT && "is-near-top",
              left < POINT_VALUE_WIDTH / 2 && "is-near-start",
            )}
            style={{
              "--point-x": `${left}px`,
              "--point-y": `${top}px`,
            }}
            aria-label={`${targetLabel} ${formatted} at beat ${point.beat.toFixed(2)}`}
            aria-pressed={selected}
            onPointerDown={(event) => {
              stopLaneBubble(event);
              setIsEditingSurface(true);
              toggleAutomationPointSelection(point.id, event.shiftKey);
              beginDrag(event, point.id, point.beat, point.value);
            }}
            onKeyDown={(event) => handlePointKeyDown(event, point.id)}
            onClick={stopLaneBubble}
            onDoubleClick={stopLaneBubble}
          >
            <span className="editor-automation-point-value" aria-hidden>
              {formatted}
            </span>
          </button>
        );
      })}
      <span className="sr-only" aria-live="polite">
        {selectedPointIds.length} automation point{selectedPointIds.length === 1 ? "" : "s"} selected
      </span>
    </div>
  );
}
