"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  dismissTrackInsertWarning,
  getTrackInsertWarnings,
  subscribeTrackInsertWarnings,
} from "@/lib/audio/track-insert-warning-store";
import {
  countEnabledTrackInserts,
  trackInsertChainHeading,
} from "@/lib/editor/track-insert-ui";
import { cn } from "@/lib/utils";
import type { StoreAction, Track } from "@/lib/project";
import {
  TRACK_INSERT_SLOT_ORDER,
} from "@composer/desktop/shared/track-inserts";
import { TrackInsertSlotSection } from "./TrackInsertSlotSection";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

type TrackInsertsPopoverProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
};

function useTrackWarnings(trackId: string) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeTrackInsertWarnings(listener),
    [],
  );
  const getSnapshot = useCallback(
    () => getTrackInsertWarnings(trackId),
    [trackId],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function TrackInsertsPopover({ track, dispatch }: TrackInsertsPopoverProps) {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLHeadingElement>(null);
  const firstToggleRef = useRef<HTMLButtonElement>(null);
  const enabledCount = countEnabledTrackInserts(track.inserts);
  const fxLabel = `${track.name} effects (${enabledCount} enabled)`;
  const warnings = useTrackWarnings(track.id);

  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault();
    if (track.locked) {
      headerRef.current?.focus();
      return;
    }
    firstToggleRef.current?.focus();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                "editor-track-fx-btn",
                enabledCount > 0 && "is-active",
              )}
              aria-label={fxLabel}
              aria-expanded={open}
              aria-haspopup="dialog"
              onClick={stopRowOverlay}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
            >
              FX
              {enabledCount > 0 ? (
                <span className="editor-track-fx-count" aria-hidden>
                  {enabledCount}
                </span>
              ) : null}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{fxLabel}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        className="editor-track-inserts-popover"
        onOpenAutoFocus={handleOpenAutoFocus}
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
      >
        <header className="editor-track-inserts-header">
          <h2
            ref={headerRef}
            tabIndex={track.locked ? -1 : undefined}
            className="editor-track-inserts-title"
          >
            {track.name}
          </h2>
          <p className="editor-track-inserts-chain">{trackInsertChainHeading()}</p>
          {track.locked ? (
            <p className="editor-track-inserts-locked" role="note">
              Track is locked. Inserts are read-only.
            </p>
          ) : null}
        </header>
        {warnings.length > 0 ? (
          <div className="editor-track-inserts-alerts" role="presentation">
            {warnings.map((warning) => (
              <div
                key={`${warning.slot}:${warning.message}`}
                className="editor-track-inserts-alert"
                role="alert"
              >
                <p>{warning.message}</p>
                <button
                  type="button"
                  className="editor-track-inserts-alert-dismiss"
                  onClick={() => dismissTrackInsertWarning(track.id, warning.slot)}
                  aria-label={`Dismiss ${warning.slot} warning`}
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="editor-track-inserts-scroll">
          {TRACK_INSERT_SLOT_ORDER.map((slot, index) => (
            <TrackInsertSlotSection
              key={slot}
              trackId={track.id}
              trackName={track.name}
              slot={slot}
              slotState={track.inserts[slot]}
              locked={track.locked}
              dispatch={dispatch}
              toggleRef={index === 0 ? firstToggleRef : undefined}
            />
          ))}
        </div>
        {!track.locked ? (
          <p className="editor-track-inserts-footnote">
            Changes apply on release
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
