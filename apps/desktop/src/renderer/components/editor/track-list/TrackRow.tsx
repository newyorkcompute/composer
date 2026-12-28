"use client";

import { memo, useRef, useState, type KeyboardEvent } from "react";
import { createMenuController, Menu } from "@composer/ui/components/menu";
import { TrackHeaderMenuTrigger } from "@/components/ui/editor-overlays";
import { hasDrumPads } from "@composer/song";
import { useSampleDrop } from "@/hooks/useSampleDrop";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  areTrackRowPropsEqual,
  getTrackRowDensity,
  type TrackRowProps,
} from "@/lib/editor/track-list";
import { RowDevicesButton, RowMixButton } from "./RowButtons";
import { TrackAutomationPopover } from "./TrackAutomationPopover";
import { TrackRowContextMenu } from "./TrackRowContextMenu";
import { TrackRowIdentity } from "./TrackRowIdentity";
import { TrackRowMixControls } from "./TrackRowMixControls";

export const TrackRow = memo(function TrackRow({
  track,
  index,
  isSelected,
  isDragging,
  isAudible,
  accentColor,
  groupColor,
  trackRowHeight,
  dispatch,
  onSelectTrack,
  onOpenTrack,
  onOpenDevices,
  onBeginTrackDrag,
  onCreateTrack,
  onDuplicateTrack,
  onBounceTrack,
  onDeleteUnusedTracks,
  unusedTrackCount = 0,
  automationUi,
  project,
}: TrackRowProps) {
  const rowDensity = getTrackRowDensity(trackRowHeight);
  const [menuController] = useState(() => createMenuController());
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState(track.name);
  const rowRef = useRef<HTMLDivElement>(null);
  const skipBlurCommitRef = useRef(false);
  const skipFinalFocusRef = useRef(false);

  // A drum kit has a pad for each sound, so its header leaves the drag to the arrangement.
  const takesSamples = track.kind === "midi" && !track.locked && !hasDrumPads(track);
  const sampleDrop = useSampleDrop(() =>
    takesSamples ? { trackId: track.id, pitch: null } : null,
  );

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
      void menuController.open({ anchor: event.currentTarget, focus: "first" });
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
      <TrackHeaderMenuTrigger
        ref={rowRef}
        disabled={isRenaming}
        selected={isSelected}
        dragging={isDragging}
        inaudible={!isAudible}
        dropTarget={sampleDrop.target !== null}
        grouped={groupColor !== undefined}
        density={rowDensity}
        style={{
          "--track-row-height": `${trackRowHeight}px`,
          "--track-accent": accentColor,
          "--group-accent": groupColor,
        }}
        role="group"
        tabIndex={0}
        aria-label={`${track.name} track`}
        data-track-id={track.id}
        data-track-index={index}
        data-track-kind={track.kind}
        data-audible={isAudible ? "true" : "false"}
        data-dragging={isDragging ? "true" : "false"}
        onPointerDownCapture={() => setActiveEditingSurface("arrangement")}
        onDoubleClick={openTrack}
        {...sampleDrop.dropProps}
        onKeyDown={handleRowKeyDown}
      >
        <div className="editor-track-color-bar" aria-hidden />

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

        <div className="editor-track-ms">
          <RowMixButton
            kind="mute"
            noun="track"
            pressed={track.mute}
            onToggle={() =>
              dispatch({ type: "SET_TRACK_MUTE", trackId: track.id, mute: !track.mute })
            }
          />
          <RowMixButton
            kind="solo"
            noun="track"
            pressed={track.solo}
            onToggle={() =>
              dispatch({ type: "SET_CHANNEL_SOLO", channelId: track.id, solo: !track.solo })
            }
          />
        </div>

        <div className="editor-track-fx">
          <TrackAutomationPopover
            track={track}
            project={project}
            dispatch={dispatch}
            activeTarget={automationUi.visible ? automationUi.target : null}
            isLaneVisible={automationUi.visible && automationUi.trackId === track.id}
          />
          <RowDevicesButton channel={track} onOpen={() => onOpenDevices(track.id)} />
        </div>

        <TrackRowMixControls
          track={track}
          dispatch={dispatch}
          automationUi={automationUi}
        />

        {/* eslint-disable-next-line no-restricted-syntax -- covers the header, and is dragged to reorder tracks */}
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
      </TrackHeaderMenuTrigger>
      <TrackRowContextMenu
        track={track}
        dispatch={dispatch}
        onRename={() => startRename()}
        onCreateTrack={(kind) => onCreateTrack?.(track.id, kind)}
        onDuplicateTrack={(includeContent) => onDuplicateTrack?.(track.id, includeContent)}
        onBounceTrack={() => void onBounceTrack?.(track.id)}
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
