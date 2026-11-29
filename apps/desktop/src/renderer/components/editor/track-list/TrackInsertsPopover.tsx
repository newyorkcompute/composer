"use client";

import { useCallback, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  countEnabledTrackInserts,
  trackInsertChainHeading,
} from "@/lib/editor/track-insert-ui";
import type { StoreAction, Track } from "@/lib/project";
import { TrackInsertChain } from "./TrackInsertChain";
import { TrackInsertWarningAlerts } from "./TrackInsertWarningAlerts";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

type TrackInsertsPopoverProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  /** Called when the FX popover opens so the docked device rack can expand for this track. */
  onRevealDeviceRack?: (trackId: string) => void;
};

export function TrackInsertsPopover({
  track,
  dispatch,
  onRevealDeviceRack,
}: TrackInsertsPopoverProps) {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLHeadingElement>(null);
  const firstToggleRef = useRef<HTMLButtonElement>(null);
  const enabledCount = countEnabledTrackInserts(track.inserts);
  const fxLabel = `${track.name} effects (${enabledCount} enabled)`;

  const getInitialFocus = useCallback(
    () => (track.locked ? headerRef.current : firstToggleRef.current),
    [track.locked],
  );

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      setOpen(nextOpen);
      if (nextOpen) onRevealDeviceRack?.(track.id);
    },
    [onRevealDeviceRack, track.id],
  );

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              editor="inserts"
              active={enabledCount > 0}
              aria-label={fxLabel}
              onClick={stopRowOverlay}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
            />
          }
        >
          FX
          {enabledCount > 0 ? (
            <span className="editor-track-fx-count" aria-hidden>
              {enabledCount}
            </span>
          ) : null}
        </TooltipTrigger>
        <TooltipContent>{fxLabel}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        editor="inserts"
        initialFocus={getInitialFocus}
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
      >
        <header className="editor-track-inserts-header">
          <PopoverTitle
            ref={headerRef}
            tabIndex={track.locked ? -1 : undefined}
            editor="inserts"
          >
            {track.name}
          </PopoverTitle>
          <p className="editor-track-inserts-chain">{trackInsertChainHeading()}</p>
          {track.locked ? (
            <p className="editor-track-inserts-locked" role="note">
              Track is locked. Inserts are read-only.
            </p>
          ) : null}
        </header>
        <TrackInsertWarningAlerts trackId={track.id} />
        <div className="editor-track-inserts-scroll">
          <TrackInsertChain
            track={track}
            dispatch={dispatch}
            firstToggleRef={firstToggleRef}
            surface="popover"
          />
        </div>
        {!track.locked ? (
          <p className="editor-track-inserts-footnote">
            Drag knobs vertically · changes apply on release
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
