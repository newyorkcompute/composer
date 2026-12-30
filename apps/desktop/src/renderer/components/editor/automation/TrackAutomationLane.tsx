"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  automationDisplayPolylineToPath,
  buildAutomationDisplayPolyline,
} from "@composer/desktop/shared/automation-display-path";
import {
  automationBaseValue,
  getAutomationTargetSpec,
  volumeTargetOf,
  type TrackAutomationTarget,
  automationLabel,
} from "@composer/song/automation-targets";
import {
  createAutomationPointId,
  findAutomationPointAtBeat,
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
  type TrackAutomationLane as AutomationLane,
} from "@composer/song/track-automation";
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
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { useAutomationPointDrag } from "@/hooks/useAutomationPointDrag";
import { useAutomationLaneKeyboard } from "@/hooks/useAutomationLaneKeyboard";
import type { AutomationChannel, StoreAction } from "@composer/song";
import type { SnapMode } from "@composer/song/clip-edit";
import { cn } from "@composer/ui/lib/utils";

function stopLaneBubble(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

/** The room that the value above a point needs. Near an edge of the lane it moves aside. */
const POINT_VALUE_HEIGHT = 18;
const POINT_VALUE_WIDTH = 44;

function AutomationCurve({
  channel,
  lane,
  target,
  projectEndBeat,
  pixelsPerBeat,
  laneHeight,
  className,
}: {
  channel: AutomationChannel;
  lane: AutomationLane | undefined;
  target: TrackAutomationTarget;
  projectEndBeat: number;
  pixelsPerBeat: number;
  laneHeight: number;
  className: string;
}) {
  const baseValue = automationBaseValue(channel, target);
  const path = useMemo(
    () =>
      automationDisplayPolylineToPath(
        buildAutomationDisplayPolyline({ lane, baseValue, projectEndBeat, target }),
        (vertex) => ({
          x: beatToPx(vertex.beat, pixelsPerBeat),
          y: laneYFromValue(vertex.value, laneHeight, target),
        }),
      ),
    [baseValue, lane, laneHeight, pixelsPerBeat, projectEndBeat, target],
  );
  return <path d={path} className={className} />;
}

type TrackAutomationLaneProps = {
  channel: AutomationChannel;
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
  channel,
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
  /** Selecting a track can open its lane between the two clicks of a double-click. */
  const startedElsewhereRef = useRef<boolean | null>(null);
  const [isEditingSurface, setIsEditingSurface] = useState(false);
  const lane = getAutomationLane(channel.automation, target);
  const spec = getAutomationTargetSpec(target);
  const readOnly = channel.locked;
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
    cancelDrag,
  } = useAutomationPointDrag({
    channel,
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
    channel,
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

  const otherLanes = channel.automation.filter(
    (other) => other.target !== target && other.enabled && other.points.length > 0,
  );

  const curveView = { channel, projectEndBeat, pixelsPerBeat, laneHeight: trackRowHeight };

  const handleMouseDown = (event: React.MouseEvent) => {
    if (event.detail <= 1) startedElsewhereRef.current = false;
    else if (startedElsewhereRef.current === null) startedElsewhereRef.current = true;
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    stopLaneBubble(event);
    if (readOnly || startedElsewhereRef.current) return;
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
        channelId: channel.id,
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
    dispatch({
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      channelId: channel.id,
      target,
      point: { id, beat, value },
    });
    setAutomationPointSelection([id]);
  };

  const targetLabel = automationLabel(channel, target);
  const ariaLabel = `${channel.name} ${targetLabel} automation lane`;

  return (
    <div
      ref={laneRef}
      className={cn(
        "editor-automation-lane",
        target === volumeTargetOf(channel) && "is-volume",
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
      onPointerDownCapture={() => setActiveEditingSurface("arrangement")}
      onMouseDown={handleMouseDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onFocus={() => setIsEditingSurface(true)}
      onBlur={() => setIsEditingSurface(false)}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      onContextMenu={stopLaneBubble}
    >
      <p className="editor-automation-lane-instructions">
        Double-click to add a point. Drag points to edit. Arrow keys nudge. Delete removes selected
        points.
      </p>
      <span className="editor-automation-lane-label" aria-hidden>
        {targetLabel}
        {otherLanes.length > 0 && ` + ${otherLanes.length} more`}
      </span>
      <svg
        className="editor-automation-lane-path"
        width="100%"
        height={trackRowHeight}
        aria-hidden
      >
        {otherLanes.map((other) => (
          <AutomationCurve
            key={other.target}
            {...curveView}
            lane={other}
            target={other.target}
            className="editor-automation-lane-curve is-other"
          />
        ))}
        <AutomationCurve
          {...curveView}
          lane={displayLane}
          target={target}
          className="editor-automation-lane-curve"
        />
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
