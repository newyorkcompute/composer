"use client";

import { Volume2, VolumeX, Headphones } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import type { Track } from "@/lib/project";
import { cn } from "@/lib/utils";

function TrackRow({ track, index }: { track: Track; index: number }) {
  const { project, dispatch } = useProjectStore();
  const { trackRowHeight } = useArrangementZoom();
  const isSelected = project.selection.trackIds.includes(track.id);

  return (
    <div
      className={cn("editor-track-header", isSelected && "is-selected")}
      style={{ height: trackRowHeight }}
      role="row"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span
          className="editor-track-dot"
          style={{ backgroundColor: `var(--track-${index % 6})` }}
          aria-hidden
        />
        <span className="truncate text-xs font-medium">{track.name}</span>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
          {track.kind}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className={cn(
                "relative z-[1]",
                track.mute && "border-primary bg-primary/10 text-primary",
              )}
              onClick={() =>
                dispatch({ type: "SET_TRACK_MUTE", trackId: track.id, mute: !track.mute })
              }
              aria-label={track.mute ? "Unmute track" : "Mute track"}
              aria-pressed={track.mute}
            >
              <VolumeX size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{track.mute ? "Unmute" : "Mute"}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className={cn(
                "relative z-[1]",
                track.solo && "border-primary bg-primary/10 text-primary",
              )}
              onClick={() =>
                dispatch({ type: "SET_TRACK_SOLO", trackId: track.id, solo: !track.solo })
              }
              aria-label={track.solo ? "Unsolo track" : "Solo track"}
              aria-pressed={track.solo}
            >
              <Headphones size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{track.solo ? "Unsolo" : "Solo"}</TooltipContent>
        </Tooltip>
        <Slider
          className="relative z-[1] w-12"
          min={0}
          max={1}
          step={0.01}
          value={[track.volume]}
          onValueChange={([volume]) =>
            dispatch({
              type: "SET_TRACK_VOLUME",
              trackId: track.id,
              volume,
            })
          }
          aria-label={`${track.name} volume`}
        />
        <Volume2 size={12} className="text-muted-foreground shrink-0" aria-hidden />
      </div>
      <button
        type="button"
        className="absolute inset-0 z-0 border-0 bg-transparent cursor-pointer"
        onClick={() =>
          dispatch({
            type: "SET_SELECTION",
            selection: {
              ...project.selection,
              trackIds: [track.id],
            },
          })
        }
        aria-label={`Select ${track.name}`}
      />
    </div>
  );
}

export function TrackList() {
  const { project } = useProjectStore();

  return (
    <div className="editor-track-list" role="table" aria-label="Tracks">
      {project.tracks.map((track, i) => (
        <TrackRow key={track.id} track={track} index={i} />
      ))}
    </div>
  );
}
