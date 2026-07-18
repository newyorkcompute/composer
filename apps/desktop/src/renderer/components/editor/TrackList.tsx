"use client";

import { useEffect, useRef, useState } from "react";
import { Headphones, Pencil, Trash2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useArrangementScrollViewport } from "@/hooks/useArrangementScrollViewport";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
  type InstrumentId,
} from "@/lib/audio/instruments";
import { isTrackAudible } from "@/lib/audio/track-audible";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import type { Track } from "@/lib/project";
import { cn } from "@/lib/utils";
import { TrackLevelMeter } from "./TrackLevelMeter";

const trackInstrumentSelectClassName = cn(
  "h-6 max-w-28 min-w-0 truncate rounded-md border border-input bg-transparent px-1.5 py-0 text-[10px] transition-colors outline-none",
  "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50",
  "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
  "dark:bg-input/30",
);

function TrackRow({ track, index }: { track: Track; index: number }) {
  const { project, dispatch } = useProjectStore();
  const { trackRowHeight } = useArrangementZoom();
  const isSelected = project.selection.trackIds.includes(track.id);
  const isAudible = isTrackAudible(track, project.tracks);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(track.name);
  const [draftVolume, setDraftVolume] = useState(track.volume);
  const [draftPan, setDraftPan] = useState(track.pan);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipBlurCommitRef = useRef(false);
  const isDraggingVolumeRef = useRef(false);
  const isDraggingPanRef = useRef(false);

  useEffect(() => {
    if (!isRenaming) return;
    const input = inputRef.current;
    input?.focus();
    input?.select();
  }, [isRenaming]);

  useEffect(() => {
    if (isDraggingVolumeRef.current) return;
    setDraftVolume(track.volume);
  }, [track.volume]);

  useEffect(() => {
    if (isDraggingPanRef.current) return;
    setDraftPan(track.pan);
  }, [track.pan]);

  const startRename = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    skipBlurCommitRef.current = false;
    setDraftName(track.name);
    setIsRenaming(true);
  };

  const commitRename = () => {
    setIsRenaming(false);
    dispatch({ type: "RENAME_TRACK", trackId: track.id, name: draftName });
  };

  const cancelRename = () => {
    setIsRenaming(false);
  };

  const handleRenameBlur = () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    commitRename();
  };

  const stopRowOverlay = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
  };

  const beginVolumeDrag = (event: { stopPropagation: () => void }) => {
    stopRowOverlay(event);
    isDraggingVolumeRef.current = true;
    setDraftVolume(track.volume);
  };

  const cancelVolumeDrag = () => {
    isDraggingVolumeRef.current = false;
    setDraftVolume(track.volume);
  };

  const commitVolume = ([volume]: number[]) => {
    isDraggingVolumeRef.current = false;
    setDraftVolume(volume);
    dispatch({
      type: "SET_TRACK_VOLUME",
      trackId: track.id,
      volume,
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
    <div
      className={cn(
        "editor-track-header",
        isSelected && "is-selected",
        !isAudible && "is-inaudible",
      )}
      style={{ height: trackRowHeight }}
      role="row"
      data-track-id={track.id}
      data-audible={isAudible ? "true" : "false"}
      onPointerDownCapture={() => setActiveEditingSurface("arrangement")}
    >
      <div className="editor-track-identity relative z-1 flex min-w-0 flex-1 items-center gap-2">
        <span
          className="editor-track-dot"
          style={{ backgroundColor: `var(--track-${index % 6})` }}
          aria-hidden
        />
        {isRenaming ? (
          <input
            ref={inputRef}
            type="text"
            className="editor-track-rename-input"
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                event.preventDefault();
                commitRename();
              } else if (event.key === "Escape") {
                event.preventDefault();
                skipBlurCommitRef.current = true;
                cancelRename();
              }
            }}
            onBlur={handleRenameBlur}
            onClick={stopRowOverlay}
            onPointerDown={stopRowOverlay}
            aria-label={`Rename ${track.name}`}
          />
        ) : (
          <span
            className="truncate text-xs font-medium"
            onDoubleClick={startRename}
          >
            {track.name}
          </span>
        )}
        {track.kind === "audio" ? (
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
            audio
          </span>
        ) : (
          <select
            className={trackInstrumentSelectClassName}
            value={track.instrumentId}
            onChange={(event) => {
              dispatch({
                type: "SET_TRACK_INSTRUMENT",
                trackId: track.id,
                instrumentId: event.target.value as InstrumentId,
              });
            }}
            onClick={stopRowOverlay}
            onPointerDown={stopRowOverlay}
            aria-label={`${track.name} instrument`}
          >
            {INSTRUMENT_CATEGORIES.map((category) => (
              <optgroup key={category} label={INSTRUMENT_CATEGORY_LABELS[category]}>
                {INSTRUMENTS.filter((instrument) => instrument.category === category).map(
                  (instrument) => (
                    <option key={instrument.id} value={instrument.id}>
                      {instrument.label}
                    </option>
                  ),
                )}
              </optgroup>
            ))}
          </select>
        )}
        <div className="editor-track-actions ml-auto flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="relative z-1"
                onClick={startRename}
                onPointerDown={stopRowOverlay}
                aria-label={`Rename ${track.name}`}
              >
                <Pencil size={12} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Rename</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="relative z-1 text-destructive hover:text-destructive"
                onClick={(event) => {
                  stopRowOverlay(event);
                  dispatch({ type: "REMOVE_TRACK", trackId: track.id });
                }}
                onPointerDown={stopRowOverlay}
                aria-label={`Remove ${track.name}`}
              >
                <Trash2 size={12} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Remove {track.name} (undo with Cmd+Z)
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div className="relative z-1 flex items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className={cn(
                "relative z-1",
                track.mute && "border-primary bg-primary/10 text-primary",
              )}
              onClick={(event) => {
                stopRowOverlay(event);
                dispatch({ type: "SET_TRACK_MUTE", trackId: track.id, mute: !track.mute });
              }}
              onPointerDown={stopRowOverlay}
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
                "relative z-1",
                track.solo && "border-primary bg-primary/10 text-primary",
              )}
              onClick={(event) => {
                stopRowOverlay(event);
                dispatch({ type: "SET_TRACK_SOLO", trackId: track.id, solo: !track.solo });
              }}
              onPointerDown={stopRowOverlay}
              aria-label={track.solo ? "Unsolo track" : "Solo track"}
              aria-pressed={track.solo}
            >
              <Headphones size={14} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{track.solo ? "Unsolo" : "Solo"}</TooltipContent>
        </Tooltip>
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
              onValueChange={([pan]) => setDraftPan(pan)}
              onValueCommit={commitPan}
              onPointerDown={beginPanDrag}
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
          <div className="editor-track-volume-control">
            <TrackLevelMeter trackId={track.id} trackName={track.name} />
            <Slider
              className="editor-track-volume-slider"
              min={0}
              max={1}
              step={0.01}
              value={[draftVolume]}
              onValueChange={([volume]) => setDraftVolume(volume)}
              onValueCommit={commitVolume}
              onPointerDown={beginVolumeDrag}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancelVolumeDrag();
                }
              }}
              onBlur={cancelVolumeDrag}
              aria-label={`${track.name} volume`}
            />
          </div>
        </div>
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
              clipIds: [],
              noteIds: [],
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
  const { trackRowHeight } = useArrangementZoom();
  const listRef = useRef<HTMLDivElement>(null);
  const viewport = useArrangementScrollViewport(listRef, ".editor-track-scroll", {
    trackRowHeight,
    pixelsPerBeat: 1,
    trackCount: project.tracks.length,
    includeHorizontal: false,
  });

  return (
    <div ref={listRef} className="editor-track-list" role="table" aria-label="Tracks">
      {viewport.topSpacerHeight > 0 && (
        <div
          className="editor-track-spacer"
          style={{ height: viewport.topSpacerHeight }}
          data-track-spacer="top"
          data-track-index={Math.max(0, viewport.trackIndexRange.startIndex - 1)}
          aria-hidden
        />
      )}
      {project.tracks
        .slice(viewport.trackIndexRange.startIndex, viewport.trackIndexRange.endIndex)
        .map((track, sliceIndex) => {
          const index = viewport.trackIndexRange.startIndex + sliceIndex;
          return <TrackRow key={track.id} track={track} index={index} />;
        })}
      {viewport.bottomSpacerHeight > 0 && (
        <div
          className="editor-track-spacer"
          style={{ height: viewport.bottomSpacerHeight }}
          data-track-spacer="bottom"
          data-track-index={viewport.trackIndexRange.endIndex}
          aria-hidden
        />
      )}
    </div>
  );
}
