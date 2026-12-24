"use client";

import { barBeats } from "@composer/desktop/shared/time-signature";
import { useCallback, useRef, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { EditorButton } from "@/components/ui/editor-chrome";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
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
import type { Project, StoreAction, Track } from "@/lib/project";
import {
  createAutomationPointId,
  evaluateAutomationAtBeat,
  findAutomationPointAtBeat,
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
} from "@composer/desktop/shared/track-automation";
import {
  automationBaseValue,
  getAutomationTargetSpec,
  listAutomationTargets,
  type TrackAutomationTarget,
} from "@composer/desktop/shared/automation-targets";
import { useArrangementSession } from "@/hooks/useArrangementSession";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

type TrackAutomationPopoverProps = {
  track: Track;
  project: Pick<Project, "lengthBars" | "timeSignature">;
  dispatch: (action: StoreAction) => void;
  activeTarget: TrackAutomationTarget | null;
  isLaneVisible: boolean;
};

/** Holds the button's own text, "A 3", as speech control goes by what is on screen. */
function automationButtonLabel(
  track: Track,
  target: TrackAutomationTarget | null,
  count: number,
): string {
  const subject = target ? `${getAutomationTargetSpec(target).label} automation` : "automation";
  return count > 0 ? `${track.name} A ${count}, ${subject}` : `${track.name} ${subject}`;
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
  const groups = listAutomationTargets(track.inserts);
  const endBeat = projectEndBeat(project.lengthBars, barBeats(project.timeSignature));
  const readOnly = track.locked;

  const getInitialFocus = useCallback(
    () => (readOnly ? lockedNoteRef.current : firstTargetRef.current),
    [readOnly],
  );

  const addAtPlayhead = useCallback(
    (target: TrackAutomationTarget) => {
      if (readOnly) return;
      const lane = getAutomationLane(track.automation, target);
      if (lane && lane.points.length >= MAX_AUTOMATION_POINTS_PER_LANE) return;
      const beat = snapBeatForMode(
        Math.min(endBeat, Math.max(0, playbackEngine.getCurrentBeat())),
        snapMode,
        barBeats(project.timeSignature),
      );
      const baseValue = automationBaseValue(track, target);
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
    [dispatch, endBeat, project.timeSignature, readOnly, snapMode, track],
  );

  const shownTarget = isLaneVisible ? activeTarget : null;
  const shownLane = shownTarget ? getAutomationLane(track.automation, shownTarget) : undefined;
  const shownCount = shownLane?.points.length ?? 0;
  const activeCount = shownTarget
    ? shownCount
    : track.automation.reduce((sum, { points }) => sum + points.length, 0);
  const atCap = shownCount >= MAX_AUTOMATION_POINTS_PER_LANE;
  const label = automationButtonLabel(track, shownTarget, activeCount);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              editor="automation"
              active={isLaneVisible || activeCount > 0}
              aria-label={label}
              aria-pressed={isLaneVisible}
              onClick={stopRowOverlay}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
            />
          }
        >
          A{activeCount > 0 ? ` ${activeCount}` : null}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        editor="automation"
        initialFocus={getInitialFocus}
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
      >
        <header className="editor-track-automation-heading">
          <PopoverTitle editor="automation">
            {track.name}
          </PopoverTitle>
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
        <div className="editor-track-automation-body editor-scrollbar">
          {groups.map((group, groupIndex) => (
            <div
              key={group.id}
              role="group"
              className="editor-track-automation-group"
              aria-label={group.label}
            >
              <h3 className="editor-track-automation-group-label">{group.label}</h3>
              {group.targets.map(({ target, label: targetLabel }, index) => {
                const isActive = target === shownTarget;
                const count = getAutomationLane(track.automation, target)?.points.length ?? 0;
                return (
                  <EditorButton
                    key={target}
                    ref={groupIndex === 0 && index === 0 ? firstTargetRef : undefined}
                    editor="automation-row"
                    active={isActive}
                    aria-pressed={isActive}
                    onClick={() => showAutomationLane(track.id, target)}
                  >
                    <span>{targetLabel}</span>
                    {count > 0 ? (
                      <span className="editor-track-automation-meta">
                        {count} point{count === 1 ? "" : "s"}
                      </span>
                    ) : null}
                  </EditorButton>
                );
              })}
            </div>
          ))}
        </div>
        {shownTarget ? (
          <div className="editor-track-automation-actions">
            <label
              className="editor-track-automation-row"
              title="When off, the setting stays where it is. The points are kept."
            >
              <Checkbox
                plain
                checked={shownLane?.enabled ?? true}
                disabled={readOnly || shownCount === 0}
                onCheckedChange={(checked) => {
                  dispatch({
                    type: "SET_TRACK_AUTOMATION_ENABLED",
                    trackId: track.id,
                    target: shownTarget,
                    enabled: checked,
                  });
                }}
              />
              Lane enabled
            </label>
            <EditorButton
              editor="automation-row"
              disabled={readOnly || atCap}
              title={atCap ? "Point cap reached (512)" : undefined}
              onClick={() => addAtPlayhead(shownTarget)}
            >
              Add point at playhead
            </EditorButton>
            <EditorButton
              editor="automation-row"
              disabled={readOnly || shownCount === 0}
              onClick={() => {
                dispatch({
                  type: "CLEAR_TRACK_AUTOMATION_LANE",
                  trackId: track.id,
                  target: shownTarget,
                });
                setAutomationPointSelection([]);
              }}
            >
              Clear lane
            </EditorButton>
            <EditorButton editor="automation-row" onClick={() => hideAutomationLane()}>
              Hide lane
            </EditorButton>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
