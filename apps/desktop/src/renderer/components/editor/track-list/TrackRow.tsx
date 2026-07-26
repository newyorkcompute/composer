"use client";

import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AudioWaveform, Music2 } from "lucide-react";
import { SelectField } from "@/components/ui/select-field";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
  type InstrumentId,
} from "@/lib/audio/instruments";
import {
  formatTrackVolumeDb,
  linearTrackVolumeToDb,
  TRACK_VOLUME_DB_STEP,
  TRACK_VOLUME_MAX_DB,
  TRACK_VOLUME_MIN_DB,
  trackVolumeDbToLinear,
} from "@/lib/audio/track-volume";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  areTrackRowPropsEqual,
  getTrackRowDensity,
  type TrackRowProps,
} from "@/lib/editor/track-list";
import { cn } from "@/lib/utils";
import { TrackLevelMeter } from "../TrackLevelMeter";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

export const TrackRow = memo(function TrackRow({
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
      tabIndex={0}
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
                {INSTRUMENT_CATEGORIES.map((category) => {
                  const options = [];
                  for (const instrument of INSTRUMENTS) {
                    if (instrument.category !== category) continue;
                    options.push(
                      <option key={instrument.id} value={instrument.id}>
                        {instrument.label}
                      </option>,
                    );
                  }
                  return (
                    <optgroup key={category} label={INSTRUMENT_CATEGORY_LABELS[category]}>
                      {options}
                    </optgroup>
                  );
                })}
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
            <hr className="editor-menu-separator" />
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
