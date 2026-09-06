"use client";

import { useEffect, useRef, useState } from "react";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  formatTrackVolumeDb,
  linearTrackVolumeToDb,
  TRACK_VOLUME_DB_STEP,
  TRACK_VOLUME_MAX_DB,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
} from "@/lib/audio/track-volume";
import type { StoreAction, Track } from "@/lib/project";
import type { AutomationLaneUiSnapshot } from "@/lib/editor/automation-lane-ui-store";
import { getAutomationLane } from "@composer/desktop/shared/track-automation";
import { cn } from "@/lib/utils";
import { TrackLevelMeter } from "../TrackLevelMeter";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

type TrackRowMixControlsProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  automationUi: AutomationLaneUiSnapshot;
};

function baselineTooltip(
  track: Track,
  target: "track.volume" | "track.pan",
  automationUi: AutomationLaneUiSnapshot,
): string | undefined {
  if (automationUi.visible === false || automationUi.trackId !== track.id) return undefined;
  const lane = getAutomationLane(track.automation, target);
  if (!lane || lane.points.length === 0) return undefined;
  return target === "track.volume"
    ? "Baseline volume before the first automation point"
    : "Baseline pan before the first automation point";
}

export function TrackRowMixControls({ track, dispatch, automationUi }: TrackRowMixControlsProps) {
  const [draftVolumeDb, setDraftVolumeDb] = useState(() =>
    linearTrackVolumeToDb(track.volume),
  );
  const [draftPan, setDraftPan] = useState(track.pan);
  const [isVolumeHovered, setIsVolumeHovered] = useState(false);
  const [isVolumeFocused, setIsVolumeFocused] = useState(false);
  const [isDraggingVolume, setIsDraggingVolume] = useState(false);
  const isDraggingVolumeRef = useRef(false);
  const isDraggingPanRef = useRef(false);
  const isVolumeTooltipOpen =
    isVolumeHovered || isVolumeFocused || isDraggingVolume;

  useEffect(() => {
    if (isDraggingVolumeRef.current) return;
    setDraftVolumeDb(linearTrackVolumeToDb(track.volume));
  }, [track.volume]);

  useEffect(() => {
    if (isDraggingPanRef.current) return;
    setDraftPan(track.pan);
  }, [track.pan]);

  const beginVolumeDrag = (event: { stopPropagation: () => void }) => {
    stopRowOverlay(event);
    isDraggingVolumeRef.current = true;
    setIsDraggingVolume(true);
    setDraftVolumeDb(linearTrackVolumeToDb(track.volume));
  };

  const cancelVolumeDrag = () => {
    isDraggingVolumeRef.current = false;
    setIsDraggingVolume(false);
    setDraftVolumeDb(linearTrackVolumeToDb(track.volume));
  };

  const commitVolume = ([volumeDb]: number[]) => {
    isDraggingVolumeRef.current = false;
    setIsDraggingVolume(false);
    setDraftVolumeDb(volumeDb);
    dispatch({
      type: "SET_TRACK_VOLUME",
      trackId: track.id,
      volume: trackVolumeDbToLinear(volumeDb),
    });
  };

  const beginPanDrag = (event: { stopPropagation: () => void }) => {
    stopRowOverlay(event);
    isDraggingPanRef.current = true;
    setDraftPan(track.pan);
  };

  const cancelPanDrag = () => {
    isDraggingPanRef.current = false;
    setDraftPan(track.pan);
  };

  const commitPan = ([pan]: number[]) => {
    isDraggingPanRef.current = false;
    setDraftPan(pan);
    dispatch({
      type: "SET_TRACK_PAN",
      trackId: track.id,
      pan,
    });
  };

  return (
    <div className="editor-track-mix-controls">
      <div className="editor-track-pan-control">
        <span className="editor-track-pan-label" aria-hidden>
          Pan
        </span>
        <Slider
          className="editor-track-pan-slider"
          min={-1}
          max={1}
          step={0.01}
          value={[draftPan]}
          title={baselineTooltip(track, "track.pan", automationUi)}
          onValueChange={([pan]) => setDraftPan(pan)}
          onValueCommit={commitPan}
          onPointerDown={beginPanDrag}
          onDoubleClick={stopRowOverlay}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") {
              event.preventDefault();
              cancelPanDrag();
            }
          }}
          onBlur={cancelPanDrag}
          aria-label={`${track.name} pan`}
        />
      </div>
      <Tooltip open={isVolumeTooltipOpen}>
        <TooltipTrigger asChild>
          <div
            className={cn(
              "editor-track-volume-control",
              isDraggingVolume && "is-dragging",
            )}
            onPointerEnter={() => setIsVolumeHovered(true)}
            onPointerLeave={() => setIsVolumeHovered(false)}
            onFocusCapture={() => setIsVolumeFocused(true)}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setIsVolumeFocused(false);
              }
            }}
            onDoubleClick={stopRowOverlay}
          >
            <TrackLevelMeter trackId={track.id} trackName={track.name} />
            <Slider
              className="editor-track-volume-slider"
              min={TRACK_VOLUME_MIN_DB}
              max={TRACK_VOLUME_MAX_DB}
              step={TRACK_VOLUME_DB_STEP}
              value={[draftVolumeDb]}
              onValueChange={([volumeDb]) => setDraftVolumeDb(volumeDb)}
              onValueCommit={commitVolume}
              onPointerDown={beginVolumeDrag}
              onDoubleClick={stopRowOverlay}
              onPointerUp={() => {
                isDraggingVolumeRef.current = false;
                setIsDraggingVolume(false);
              }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancelVolumeDrag();
                }
              }}
              onBlur={cancelVolumeDrag}
              aria-label={`${track.name} volume`}
              aria-valuetext={formatTrackVolumeDb(draftVolumeDb)}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={5}>
          {baselineTooltip(track, "track.volume", automationUi) ?? formatTrackVolumeDb(draftVolumeDb)}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
