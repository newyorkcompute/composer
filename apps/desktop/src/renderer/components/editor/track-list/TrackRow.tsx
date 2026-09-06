"use client";

import { memo, useEffect, useRef, useState } from "react";
import { AudioWaveform, Music2 } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  areTrackRowPropsEqual,
  getTrackRowDensity,
  type TrackRowProps,
} from "@/lib/editor/track-list";
import { cn } from "@/lib/utils";
import { TrackInsertsPopover } from "./TrackInsertsPopover";
import { TrackAutomationPopover } from "./TrackAutomationPopover";
import { TrackRowContextMenu } from "./TrackRowContextMenu";
import { TrackRowIdentity } from "./TrackRowIdentity";
import { TrackRowMixControls } from "./TrackRowMixControls";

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
  automationUi,
  project,
}: TrackRowProps) {
  const rowDensity = getTrackRowDensity(trackRowHeight);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(track.name);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const skipBlurCommitRef = useRef(false);
  const trackColor = `var(--track-${index % 6})`;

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

  const handleRenameBlur = () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    commitRename();
  };

  const cancelRename = () => {
    setIsRenaming(false);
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

      <TrackRowIdentity
        track={track}
        dispatch={dispatch}
        isRenaming={isRenaming}
        draftName={draftName}
        onDraftNameChange={setDraftName}
        onCommitRename={commitRename}
        onRenameBlur={handleRenameBlur}
        onCancelRename={cancelRename}
        onSkipBlurCommit={() => {
          skipBlurCommitRef.current = true;
        }}
        onStartRename={startRename}
      />

      <div className="editor-track-fx">
        <TrackAutomationPopover
          track={track}
          project={project}
          dispatch={dispatch}
          activeTarget={automationUi.visible ? automationUi.target : null}
          isLaneVisible={automationUi.visible && automationUi.trackId === track.id}
        />
        <TrackInsertsPopover track={track} dispatch={dispatch} />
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

      <TrackRowMixControls
        track={track}
        dispatch={dispatch}
        automationUi={automationUi}
      />

      <button
        type="button"
        className="editor-track-select-overlay"
        onClick={selectTrack}
        aria-label={`Select ${track.name}`}
      />
      {menu ? (
        <TrackRowContextMenu
          track={track}
          menu={menu}
          dispatch={dispatch}
          onRename={startRename}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}, areTrackRowPropsEqual);
