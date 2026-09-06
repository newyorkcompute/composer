"use client";

import { useCallback, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { projectEndBeat, snapBeatForMode } from "@/lib/editor/clip-edit";
import {
  hideAutomationLane,
  showAutomationLane,
  setAutomationPointSelection,
} from "@/lib/editor/automation-lane-ui-store";
import { cn } from "@/lib/utils";
import type { Project, StoreAction, Track } from "@/lib/project";
import {
  createAutomationPointId,
  evaluateAutomationAtBeat,
  findAutomationPointAtBeat,
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
} from "@composer/desktop/shared/track-automation";
import {
  getAutomationTargetSpec,
  listV11AutomationTargetSpecs,
  type TrackAutomationTargetV11,
} from "@composer/desktop/shared/automation-targets";
import { useArrangementSession } from "@/hooks/useArrangementSession";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

type TrackAutomationPopoverProps = {
  track: Track;
  project: Pick<Project, "lengthBars" | "timeSignature">;
  dispatch: (action: StoreAction) => void;
  activeTarget: TrackAutomationTargetV11 | null;
  isLaneVisible: boolean;
};

function automationButtonLabel(track: Track, target: TrackAutomationTargetV11 | null): string {
  if (!target) return `${track.name} automation`;
  const spec = getAutomationTargetSpec(target);
  const lane = getAutomationLane(track.automation, target);
  const count = lane?.points.length ?? 0;
  return `${track.name} automation: ${spec?.label ?? target}, ${count} point${count === 1 ? "" : "s"}`;
}

export function TrackAutomationPopover({
  track,
  project,
  dispatch,
  activeTarget,
  isLaneVisible,
}: TrackAutomationPopoverProps) {
  const [open, setOpen] = useState(false);
  const firstTargetRef = useRef<HTMLButtonElement>(null);
  const lockedNoteRef = useRef<HTMLParagraphElement>(null);
  const { snapMode } = useArrangementSession();
  const targets = listV11AutomationTargetSpecs();
  const endBeat = projectEndBeat(project.lengthBars, project.timeSignature.beatsPerBar);
  const readOnly = track.locked;

  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault();
    if (readOnly) {
      lockedNoteRef.current?.focus();
      return;
    }
    firstTargetRef.current?.focus();
  };

  const showTarget = useCallback(
    (target: TrackAutomationTargetV11) => {
      showAutomationLane(track.id, target);
    },
    [track.id],
  );

  const addAtPlayhead = useCallback(
    (target: TrackAutomationTargetV11) => {
      if (readOnly) return;
      const lane = getAutomationLane(track.automation, target);
      if (lane && lane.points.length >= MAX_AUTOMATION_POINTS_PER_LANE) return;
      const beat = snapBeatForMode(
        Math.min(endBeat, Math.max(0, playbackEngine.getCurrentBeat())),
        snapMode,
        project.timeSignature.beatsPerBar,
      );
      const baseValue = target === "track.volume" ? track.volume : track.pan;
      const value = evaluateAutomationAtBeat({
        lane,
        baseValue,
        beat,
      });
      const existing = findAutomationPointAtBeat(lane, beat);
      const pointId = existing?.id ?? createAutomationPointId();
      if (!pointId) return;
      dispatch({
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        trackId: track.id,
        target,
        point: { id: pointId, beat, value },
      });
      showAutomationLane(track.id, target, [pointId]);
    },
    [dispatch, endBeat, project.timeSignature.beatsPerBar, readOnly, snapMode, track],
  );

  const activeCount =
    activeTarget && isLaneVisible
      ? getAutomationLane(track.automation, activeTarget)?.points.length ?? 0
      : targets.reduce((sum, spec) => {
          const lane = getAutomationLane(track.automation, spec.target as TrackAutomationTargetV11);
          return sum + (lane?.points.length ?? 0);
        }, 0);

  const label = automationButtonLabel(track, isLaneVisible ? activeTarget : null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                "editor-track-automation-btn",
                (isLaneVisible || activeCount > 0) && "is-active",
              )}
              aria-label={label}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-pressed={isLaneVisible}
              onClick={stopRowOverlay}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
            >
              A
              {activeCount > 0 ? (
                <span className="editor-track-automation-count" aria-hidden>
                  {activeCount}
                </span>
              ) : null}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        className="editor-track-automation-popover"
        onOpenAutoFocus={handleOpenAutoFocus}
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
      >
        <header className="editor-track-automation-header">
          <h2 className="editor-track-automation-title">{track.name}</h2>
          {readOnly ? (
            <p
              ref={lockedNoteRef}
              className="editor-track-automation-locked"
              role="note"
              tabIndex={-1}
            >
              Track is locked. Automation is read-only.
            </p>
          ) : null}
        </header>
        <div className="editor-track-automation-targets">
          {targets.map((spec, index) => {
            const target = spec.target as TrackAutomationTargetV11;
            const lane = getAutomationLane(track.automation, target);
            const pointCount = lane?.points.length ?? 0;
            const atCap = pointCount >= MAX_AUTOMATION_POINTS_PER_LANE;
            const isActive = isLaneVisible && activeTarget === target;
            const enabled = lane?.enabled ?? true;
            return (
              <section key={target} className="editor-track-automation-target-section">
                <div className="editor-track-automation-target-row">
                  <button
                    ref={index === 0 ? firstTargetRef : undefined}
                    type="button"
                    className={cn(
                      "editor-track-automation-show-btn",
                      isActive && "is-active",
                    )}
                    onClick={() => showTarget(target)}
                  >
                    Show {spec.label}
                  </button>
                  <span className="editor-track-automation-point-count">
                    {pointCount}/{MAX_AUTOMATION_POINTS_PER_LANE}
                  </span>
                </div>
                <label className="editor-track-automation-enabled">
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={readOnly}
                    onChange={(event) => {
                      dispatch({
                        type: "SET_TRACK_AUTOMATION_ENABLED",
                        trackId: track.id,
                        target,
                        enabled: event.target.checked,
                      });
                    }}
                  />
                  Lane enabled
                </label>
                {!enabled ? (
                  <p className="editor-track-automation-bypass-note" role="note">
                    Playback uses static {spec.label.toLowerCase()} while bypassed. Points remain editable.
                  </p>
                ) : null}
                <button
                  type="button"
                  className="editor-track-automation-action-btn"
                  disabled={readOnly || atCap}
                  title={atCap ? "Point cap reached (512)" : undefined}
                  onClick={() => addAtPlayhead(target)}
                >
                  Add point at playhead
                </button>
                <button
                  type="button"
                  className="editor-track-automation-action-btn"
                  disabled={readOnly || pointCount === 0}
                  onClick={() => {
                    dispatch({
                      type: "CLEAR_TRACK_AUTOMATION_LANE",
                      trackId: track.id,
                      target,
                    });
                    if (isActive) setAutomationPointSelection([]);
                  }}
                >
                  Clear lane
                </button>
              </section>
            );
          })}
        </div>
        <footer className="editor-track-automation-footer">
          <button
            type="button"
            className="editor-track-automation-action-btn"
            onClick={() => hideAutomationLane()}
          >
            Hide lane
          </button>
        </footer>
      </PopoverContent>
    </Popover>
  );
}
