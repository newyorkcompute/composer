"use client";

import { memo, useRef, useState, type KeyboardEvent } from "react";
import { AudioWaveform, Music2 } from "lucide-react";
import {
  createMenuController,
  Menu,
  MenuContextTrigger,
} from "@/components/ui/menu";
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
import { TrackDevicesButton, TrackMixButton } from "@/components/ui/editor-chrome";
import { activeInserts } from "@composer/desktop/shared/track-inserts";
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
  isDragging,
  isAudible,
  accentColor,
  trackRowHeight,
  dispatch,
  onSelectTrack,
  onOpenTrack,
  onOpenDevices,
  onBeginTrackDrag,
  onCreateTrack,
  onDuplicateTrack,
  onDeleteUnusedTracks,
  unusedTrackCount = 0,
  automationUi,
  project,
}: TrackRowProps) {
  const rowDensity = getTrackRowDensity(trackRowHeight);
  const activeInsertCount = activeInserts(track.inserts).length;
  const [menuController] = useState(() => createMenuController());
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(track.name);
  const rowRef = useRef<HTMLDivElement>(null);
  const skipBlurCommitRef = useRef(false);
  const skipFinalFocusRef = useRef(false);

  const selectTrack = () => {
    onSelectTrack(track.id);
  };

  const openTrack = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    onOpenTrack(track.id);
  };

  const startRename = (event?: { stopPropagation: () => void }) => {
    event?.stopPropagation();
    skipFinalFocusRef.current = true;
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

  const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isRenaming) return;
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      menuController.open({ anchor: event.currentTarget, focus: "first" });
    }
  };

  return (
    <Menu
      controller={menuController}
      onOpenChange={(open) => {
        if (open) {
          skipFinalFocusRef.current = false;
          setActiveEditingSurface("arrangement");
          selectTrack();
        }
      }}
    >
      <MenuContextTrigger
        ref={rowRef}
        disabled={isRenaming}
        selected={isSelected}
        dragging={isDragging}
        inaudible={!isAudible}
        density={rowDensity}
        style={{ "--track-row-height": `${trackRowHeight}px` }}
        role="row"
        tabIndex={0}
        aria-label={`${track.name} track`}
        data-track-id={track.id}
        data-track-index={index}
        data-track-kind={track.kind}
        data-audible={isAudible ? "true" : "false"}
        data-dragging={isDragging ? "true" : "false"}
        onPointerDownCapture={() => setActiveEditingSurface("arrangement")}
        onDoubleClick={openTrack}
        onKeyDown={handleRowKeyDown}
      >
        <div
          className="editor-track-type-tile"
          style={{ "--track-accent": accentColor }}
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
          <Tooltip>
            <TooltipTrigger
              render={
                <TrackDevicesButton
                  active={activeInsertCount > 0}
                  onClick={(event) => {
                    stopRowOverlay(event);
                    onOpenDevices(track.id);
                  }}
                  onPointerDown={stopRowOverlay}
                  onDoubleClick={stopRowOverlay}
                  aria-label={`${track.name} devices (${activeInsertCount} on)`}
                />
              }
            >
              FX
              {activeInsertCount > 0 ? (
                <span className="editor-track-fx-count" aria-hidden>
                  {activeInsertCount}
                </span>
              ) : null}
            </TooltipTrigger>
            <TooltipContent>Devices</TooltipContent>
          </Tooltip>
        </div>

        <div className="editor-track-ms">
          <Tooltip>
            <TooltipTrigger
              render={
                <TrackMixButton
                  kind="mute"
                  onClick={(event) => {
                    stopRowOverlay(event);
                    dispatch({ type: "SET_TRACK_MUTE", trackId: track.id, mute: !track.mute });
                  }}
                  onPointerDown={stopRowOverlay}
                  onDoubleClick={stopRowOverlay}
                  aria-label={track.mute ? "Unmute track" : "Mute track"}
                  aria-pressed={track.mute}
                />
              }
            >
              M
            </TooltipTrigger>
            <TooltipContent>{track.mute ? "Unmute" : "Mute"}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <TrackMixButton
                  kind="solo"
                  onClick={(event) => {
                    stopRowOverlay(event);
                    dispatch({ type: "SET_TRACK_SOLO", trackId: track.id, solo: !track.solo });
                  }}
                  onPointerDown={stopRowOverlay}
                  onDoubleClick={stopRowOverlay}
                  aria-label={track.solo ? "Unsolo track" : "Solo track"}
                  aria-pressed={track.solo}
                />
              }
            >
              S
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
          onPointerDown={(event) => {
            if (isRenaming || event.button !== 0) return;
            selectTrack();
            onBeginTrackDrag(event, track);
          }}
          aria-label={`Select ${track.name}`}
          title={`Select ${track.name} — drag to reorder`}
        />
      </MenuContextTrigger>
      <TrackRowContextMenu
        track={track}
        dispatch={dispatch}
        onRename={() => startRename()}
        onCreateTrack={(kind) => onCreateTrack?.(track.id, kind)}
        onDuplicateTrack={(includeContent) => onDuplicateTrack?.(track.id, includeContent)}
        onDeleteUnusedTracks={onDeleteUnusedTracks}
        unusedTrackCount={unusedTrackCount}
        finalFocus={() =>
          skipFinalFocusRef.current
            ? rowRef.current?.querySelector<HTMLElement>("input")
            : rowRef.current
        }
      />
    </Menu>
  );
}, areTrackRowPropsEqual);
