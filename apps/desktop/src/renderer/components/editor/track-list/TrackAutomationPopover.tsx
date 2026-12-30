"use client";

import { stopRowOverlay } from "./stop-row-overlay";
import { barBeats } from "@composer/song/time-signature";
import { useCallback, useRef, useState, type RefObject } from "react";
import { Checkbox } from "@composer/ui/components/checkbox";
import { EditorButton } from "@/components/ui/editor-chrome";
import {
  AutomationPopoverContent,
  AutomationPopoverTitle,
  AutomationPopoverTrigger,
} from "@/components/ui/editor-overlays";
import { Popover } from "@composer/ui/components/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@composer/ui/components/tooltip";
import { audioEngine } from "@/lib/audio/audio-engine";
import { projectEndBeat, snapBeatForMode } from "@composer/song/clip-edit";
import {
  hideAutomationLane,
  isAutomationShown,
  showAutomationLane,
  setAutomationPointSelection,
  type AutomationLaneUiSnapshot,
} from "@/lib/editor/automation-lane-ui-store";
import type { AutomationChannel, Project, StoreAction } from "@composer/song";
import {
  createAutomationPointId,
  evaluateAutomationAtBeat,
  findAutomationPointAtBeat,
  getAutomationLane,
  MAX_AUTOMATION_POINTS_PER_LANE,
} from "@composer/song/track-automation";
import {
  automationBaseValue,
  automationLabel,
  listAutomationTargets,
  type TrackAutomationTarget,
} from "@composer/song/automation-targets";
import { MAX_PLUGIN_KNOBS } from "@composer/song/track-inserts";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useKnobChoice } from "@/hooks/useKnobChoice";
import { plugins } from "@/lib/audio/plugins";
import { PluginKnobPicker } from "./PluginKnobPicker";

type TrackAutomationPopoverProps = {
  channel: AutomationChannel;
  project: Pick<Project, "lengthBars" | "timeSignature">;
  dispatch: (action: StoreAction) => void;
  automationUi: AutomationLaneUiSnapshot;
  /** On the whole mix. */
  onFadeOut?: () => void;
};

/** Holds the button's own text, "A 3", as speech control goes by what is on screen. */
function automationButtonLabel(
  channel: AutomationChannel,
  target: TrackAutomationTarget | null,
  count: number,
): string {
  const subject = target ? `${automationLabel(channel, target)} automation` : "automation";
  return count > 0 ? `${channel.name} A ${count}, ${subject}` : `${channel.name} ${subject}`;
}

/** Everything that a curve can move on the channel. */
function TargetRows({
  channel,
  shownTarget,
  knobChoice,
  firstTargetRef,
}: {
  channel: AutomationChannel;
  shownTarget: TrackAutomationTarget | null;
  knobChoice: ReturnType<typeof useKnobChoice>;
  firstTargetRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <>
      {listAutomationTargets(channel).map((group, groupIndex) => (
        <div
          key={group.id}
          role="group"
          className="editor-track-automation-group"
          aria-label={group.label}
        >
          <h3 className="editor-track-automation-group-label">{group.label}</h3>
          {group.targets.map(({ target, label: targetLabel }, index) => {
            const isActive = target === shownTarget;
            const count = getAutomationLane(channel.automation, target)?.points.length ?? 0;
            return (
              <EditorButton
                key={target}
                ref={groupIndex === 0 && index === 0 ? firstTargetRef : undefined}
                editor="automation-row"
                autoFocus={target === knobChoice.returnTo}
                active={isActive}
                aria-pressed={isActive}
                onClick={() => showAutomationLane(channel.id, target)}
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
          {group.plugin && knobChoice.canChoose(group.plugin) ? (
            <EditorButton
              editor="automation-row"
              autoFocus={group.id === knobChoice.returnTo}
              disabled={channel.locked || group.targets.length >= MAX_PLUGIN_KNOBS}
              onClick={() => knobChoice.start(group.id, group.plugin!)}
            >
              Choose a knob…
            </EditorButton>
          ) : null}
        </div>
      ))}
    </>
  );
}

export function TrackAutomationPopover({
  channel,
  project,
  dispatch,
  automationUi,
  onFadeOut,
}: TrackAutomationPopoverProps) {
  const [open, setOpen] = useState(false);
  const knobChoice = useKnobChoice(channel, dispatch);
  const { choice } = knobChoice;
  const firstTargetRef = useRef<HTMLButtonElement>(null);
  const lockedNoteRef = useRef<HTMLParagraphElement>(null);
  const { snapMode } = useArrangementSession();
  const endBeat = projectEndBeat(project.lengthBars, barBeats(project.timeSignature));
  const readOnly = channel.locked;

  const getInitialFocus = useCallback(
    () => (readOnly ? lockedNoteRef.current : firstTargetRef.current),
    [readOnly],
  );

  const addAtPlayhead = useCallback(
    (target: TrackAutomationTarget) => {
      if (readOnly) return;
      const lane = getAutomationLane(channel.automation, target);
      if (lane && lane.points.length >= MAX_AUTOMATION_POINTS_PER_LANE) return;
      const beat = snapBeatForMode(
        Math.min(endBeat, Math.max(0, audioEngine.getCurrentBeat())),
        snapMode,
        barBeats(project.timeSignature),
      );
      const baseValue = automationBaseValue(channel, target);
      const value = evaluateAutomationAtBeat({
        lane,
        baseValue,
        beat,
      });
      const existing = findAutomationPointAtBeat(lane, beat);
      const pointId = existing?.id ?? createAutomationPointId();
      dispatch({
        type: "UPSERT_TRACK_AUTOMATION_POINT",
        channelId: channel.id,
        target,
        point: { id: pointId, beat, value },
      });
      showAutomationLane(channel.id, target, [pointId]);
    },
    [dispatch, endBeat, project.timeSignature, readOnly, snapMode, channel],
  );

  const shownTarget = isAutomationShown(automationUi, channel.id) ? automationUi.target : null;
  const isLaneVisible = shownTarget !== null;
  const shownLane = shownTarget ? getAutomationLane(channel.automation, shownTarget) : undefined;
  const shownCount = shownLane?.points.length ?? 0;
  const activeCount = shownTarget
    ? shownCount
    : channel.automation.reduce((sum, { points }) => sum + points.length, 0);
  const atCap = shownCount >= MAX_AUTOMATION_POINTS_PER_LANE;
  const label = automationButtonLabel(channel, shownTarget, activeCount);

  return (
    <Popover
      open={open}
      onOpenChange={(isOpen) => {
        setOpen(isOpen);
        knobChoice.reset();
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <AutomationPopoverTrigger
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
      <AutomationPopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        initialFocus={getInitialFocus}
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
      >
        {choice ? (
          <PluginKnobPicker
            pluginName={choice.plugin.name}
            read={choice.read}
            turned={plugins.turnedKnobs({ channelId: channel.id, insertId: choice.plugin.insertId }, choice.plugin.name)}
            onBack={knobChoice.back}
            onChoose={(knob) => knobChoice.choose(choice.plugin, knob)}
          />
        ) : (
          <>
            <header className="editor-track-automation-heading">
              <AutomationPopoverTitle>{channel.name}</AutomationPopoverTitle>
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
              <TargetRows
                channel={channel}
                shownTarget={shownTarget}
                knobChoice={knobChoice}
                firstTargetRef={firstTargetRef}
              />
            </div>
            {onFadeOut ? (
              <div className="editor-track-automation-actions">
                <EditorButton
                  editor="automation-row"
                  title="Brings the volume down to silence at the end of the song"
                  onClick={() => {
                    setOpen(false);
                    onFadeOut();
                  }}
                >
                  Fade out the song
                </EditorButton>
              </div>
            ) : null}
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
                        channelId: channel.id,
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
                      channelId: channel.id,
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
          </>
        )}
      </AutomationPopoverContent>
    </Popover>
  );
}
