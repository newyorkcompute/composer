"use client";

import { useState } from "react";
import { TrackVolumeControl } from "@/components/ui/editor-chrome";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDraftValue } from "@/hooks/useDraftValue";
import {
  formatTrackVolumeDb,
  formatTrackVolumeValue,
  linearTrackVolumeToDb,
  TRACK_VOLUME_DB_STEP,
  TRACK_VOLUME_MAX_DB,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
} from "@composer/song/track-volume";
import { TrackLevelMeter } from "../TrackLevelMeter";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

/** The volume slider of a track or a group, over its level meter. */
export function RowFader({
  channel,
  hint,
  onCommit,
}: {
  channel: { id: string; name: string; volume: number };
  /** Shown on hover instead of the volume. */
  hint?: string;
  onCommit: (volume: number) => void;
}) {
  const { value: shownDb, setDraft, clearDraft } = useDraftValue(
    linearTrackVolumeToDb(channel.volume),
  );
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const cancelDrag = () => {
    setIsDragging(false);
    clearDraft();
  };

  return (
    <>
      <Tooltip open={isHovered || isFocused || isDragging}>
        <TooltipTrigger
          render={
            <TrackVolumeControl
              dragging={isDragging}
              onPointerEnter={() => setIsHovered(true)}
              onPointerLeave={() => setIsHovered(false)}
              onFocusCapture={() => setIsFocused(true)}
              onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false);
              }}
              onDoubleClick={stopRowOverlay}
            />
          }
        >
          <TrackLevelMeter trackId={channel.id} trackName={channel.name} />
          <Slider
            editor="volume"
            min={TRACK_VOLUME_MIN_DB}
            max={TRACK_VOLUME_MAX_DB}
            step={TRACK_VOLUME_DB_STEP}
            value={[shownDb]}
            onValueChange={([volumeDb]) => setDraft(volumeDb)}
            onValueCommit={([volumeDb]) => {
              cancelDrag();
              onCommit(trackVolumeDbToLinear(volumeDb));
            }}
            onPointerDown={(event) => {
              stopRowOverlay(event);
              setIsDragging(true);
            }}
            onDoubleClick={stopRowOverlay}
            onPointerUp={() => setIsDragging(false)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                event.preventDefault();
                cancelDrag();
              }
            }}
            onBlur={cancelDrag}
            aria-label={`${channel.name} volume`}
            aria-valuetext={formatTrackVolumeDb(shownDb)}
          />
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={5}>
          {hint ?? formatTrackVolumeDb(shownDb)}
        </TooltipContent>
      </Tooltip>
      <span className="editor-track-volume-value" aria-hidden>
        {formatTrackVolumeValue(shownDb)}
      </span>
    </>
  );
}
