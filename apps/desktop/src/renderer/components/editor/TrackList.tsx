"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AudioWaveform, Music2 } from "lucide-react";
import { SelectField } from "@/components/ui/select-field";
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
import {
  formatTrackVolumeDb,
  linearTrackVolumeToDb,
  TRACK_VOLUME_DB_STEP,
  TRACK_VOLUME_MAX_DB,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
} from "@/lib/audio/track-volume";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  areTrackRowPropsEqual,
  createOpenTrackSelection,
  createSelectTrackSelection,
  getTrackRowDensity,
  type TrackRowProps,
} from "@/lib/editor/track-list";
import type { TrackId } from "@/lib/project";
import { cn } from "@/lib/utils";
import { TrackLevelMeter } from "./TrackLevelMeter";

const TrackRow = memo(function TrackRow({
  track,
  index,
  isSelected,
  isAudible,
  trackRowHeight,
  dispatch,
  onSelectTrack,
  onOpenTrack,
}: TrackRowProps) {
  const rowDensity = getTrackRowDensity(trackRowHeight);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(track.name);
  const [draftVolumeDb, setDraftVolumeDb] = useState(() =>
    linearTrackVolumeToDb(track.volume),
  );
  const [draftPan, setDraftPan] = useState(track.pan);
  const [isVolumeHovered, setIsVolumeHovered] = useState(false);
  const [isVolumeFocused, setIsVolumeFocused] = useState(false);
  const [isDraggingVolume, setIsDraggingVolume] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipBlurCommitRef = useRef(false);
  const isDraggingVolumeRef = useRef(false);
  const isDraggingPanRef = useRef(false);
  const trackColor = `var(--track-${index % 6})`;
  const isVolumeTooltipOpen =
    isVolumeHovered || isVolumeFocused || isDraggingVolume;

  useEffect(() => {
    if (!isRenaming) return;
    const input = inputRef.current;
    input?.focus();
    input?.select();
  }, [isRenaming]);

  useEffect(() => {
    if (isDraggingVolumeRef.current) return;
    setDraftVolumeDb(linearTrackVolumeToDb(track.volume));
  }, [track.volume]);

  useEffect(() => {
    if (isDraggingPanRef.current) return;
    setDraftPan(track.pan);
  }, [track.pan]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [menu]);

  const selectTrack = () => {
    onSelectTrack(track.id);
  };

  const openTrack = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    onOpenTrack(track.id);
  };

  const startRename = (event?: { stopPropagation: () => void }) => {
    event?.stopPropagation();
    setMenu(null);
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
    <div
      className={cn(
        "editor-track-header",
        isSelected && "is-selected",
        !isAudible && "is-inaudible",
        rowDensity === "compact" && "is-row-compact",
        rowDensity === "spacious" && "is-row-spacious",
      )}
      style={{ height: trackRowHeight }}
      role="row"
      data-track-id={track.id}
      data-track-kind={track.kind}
      data-audible={isAudible ? "true" : "false"}
      onPointerDownCapture={() => setActiveEditingSurface("arrangement")}
      onDoubleClick={openTrack}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setActiveEditingSurface("arrangement");
        selectTrack();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <div
        className="editor-track-type-tile"
        style={{ backgroundColor: trackColor }}
        aria-hidden
      >
        {track.kind === "audio" ? (
          <AudioWaveform className="editor-track-type-icon" strokeWidth={2.25} />
        ) : (
          <Music2 className="editor-track-type-icon" strokeWidth={2.25} />
        )}
      </div>

      <div className="editor-track-identity">
        <div className="editor-track-name-row">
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
            <span className="editor-track-name" onDoubleClick={startRename}>
              {track.name}
            </span>
          )}
        </div>
        {!isRenaming && (
          <div className="editor-track-detail">
            {track.kind === "audio" ? (
              <span className="editor-track-kind-label">Audio</span>
            ) : (
              <SelectField
                className="editor-track-instrument-select"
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
                onDoubleClick={stopRowOverlay}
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
              </SelectField>
            )}
          </div>
        )}
      </div>

      <div className="editor-track-ms">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="editor-track-ms-btn is-mute"
              onClick={(event) => {
                stopRowOverlay(event);
                dispatch({ type: "SET_TRACK_MUTE", trackId: track.id, mute: !track.mute });
              }}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
              aria-label={track.mute ? "Unmute track" : "Mute track"}
              aria-pressed={track.mute}
            >
              M
            </button>
          </TooltipTrigger>
          <TooltipContent>{track.mute ? "Unmute" : "Mute"}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="editor-track-ms-btn is-solo"
              onClick={(event) => {
                stopRowOverlay(event);
                dispatch({ type: "SET_TRACK_SOLO", trackId: track.id, solo: !track.solo });
              }}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
              aria-label={track.solo ? "Unsolo track" : "Solo track"}
              aria-pressed={track.solo}
            >
              S
            </button>
          </TooltipTrigger>
          <TooltipContent>{track.solo ? "Unsolo" : "Solo"}</TooltipContent>
        </Tooltip>
      </div>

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
            {formatTrackVolumeDb(draftVolumeDb)}
          </TooltipContent>
        </Tooltip>
      </div>

      <button
        type="button"
        className="editor-track-select-overlay"
        onClick={selectTrack}
        aria-label={`Select ${track.name}`}
      />
      {menu &&
        createPortal(
          <div
            className="editor-section-menu editor-track-menu"
            style={{ left: menu.x, top: menu.y }}
            role="menu"
            aria-label={`${track.name} track actions`}
            onPointerDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
          >
            <button type="button" role="menuitem" onClick={startRename}>
              <span>Rename Track</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                dispatch({
                  type: "SET_TRACK_MUTE",
                  trackId: track.id,
                  mute: !track.mute,
                });
                setMenu(null);
              }}
            >
              <span>{track.mute ? "Unmute" : "Mute"}</span>
              <span className="editor-menu-shortcut">M</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                dispatch({
                  type: "SET_TRACK_SOLO",
                  trackId: track.id,
                  solo: !track.solo,
                });
                setMenu(null);
              }}
            >
              <span>{track.solo ? "Unsolo" : "Solo"}</span>
              <span className="editor-menu-shortcut">S</span>
            </button>
            <div className="editor-menu-separator" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                dispatch({ type: "REMOVE_TRACKS", trackIds: [track.id] });
                setMenu(null);
              }}
            >
              <span>Delete Track</span>
              <span className="editor-menu-shortcut">Delete / ⌫</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}, areTrackRowPropsEqual);

export function TrackList({
  onOpenTrack,
}: {
  onOpenTrack?: () => void;
} = {}) {
  const { project, dispatch } = useProjectStore();
  const { trackRowHeight } = useArrangementZoom();
  const listRef = useRef<HTMLDivElement>(null);
  const selectionBarRangeRef = useRef(project.selection.barRange);
  selectionBarRangeRef.current = project.selection.barRange;
  const tracksRef = useRef(project.tracks);
  tracksRef.current = project.tracks;
  const selectedTrackIds = project.selection.trackIds;
  const tracks = project.tracks;
  const onSelectTrack = useCallback(
    (trackId: TrackId) => {
      dispatch({
        type: "SET_SELECTION",
        selection: createSelectTrackSelection(trackId, selectionBarRangeRef.current),
      });
    },
    [dispatch],
  );
  const handleOpenTrack = useCallback(
    (trackId: TrackId) => {
      const track = tracksRef.current.find((candidate) => candidate.id === trackId);
      if (!track) return;
      dispatch({
        type: "SET_SELECTION",
        selection: createOpenTrackSelection(
          track,
          selectionBarRangeRef.current,
          playbackEngine.getCurrentBeat(),
        ),
      });
      onOpenTrack?.();
    },
    [dispatch, onOpenTrack],
  );
  const viewport = useArrangementScrollViewport(listRef, ".editor-track-scroll", {
    trackRowHeight,
    pixelsPerBeat: 1,
    trackCount: tracks.length,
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
      {tracks
        .slice(viewport.trackIndexRange.startIndex, viewport.trackIndexRange.endIndex)
        .map((track, sliceIndex) => {
          const index = viewport.trackIndexRange.startIndex + sliceIndex;
          return (
            <TrackRow
              key={track.id}
              track={track}
              index={index}
              isSelected={selectedTrackIds.includes(track.id)}
              isAudible={isTrackAudible(track, tracks)}
              trackRowHeight={trackRowHeight}
              dispatch={dispatch}
              onSelectTrack={onSelectTrack}
              onOpenTrack={handleOpenTrack}
            />
          );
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
