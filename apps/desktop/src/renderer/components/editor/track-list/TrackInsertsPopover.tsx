"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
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
  dismissTrackInsertWarning,
  getTrackInsertWarnings,
  subscribeTrackInsertWarnings,
} from "@/lib/audio/track-insert-warning-store";
import {
  countEnabledTrackInserts,
  trackInsertChainHeading,
} from "@/lib/editor/track-insert-ui";
import type { StoreAction, Track } from "@/lib/project";
import {
  TRACK_INSERT_SLOT_ORDER,
} from "@composer/desktop/shared/track-inserts";
import { TrackFxPluginBrowser } from "./TrackFxPluginBrowser";
import { TrackFxPluginSection } from "./TrackFxPluginSection";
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
  // Classic insert slots only — hosted plugins must not light the FX chrome.
  const enabledCount = countEnabledTrackInserts(track.inserts);
  const fxLabel = `${track.name} effects (${enabledCount} enabled)`;
  const warnings = useTrackWarnings(track.id);

  const getInitialFocus = useCallback(
    () => (track.locked ? headerRef.current : firstToggleRef.current),
    [track.locked],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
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
          {track.fxRack.map((instance, index) => (
            <TrackFxPluginSection
              key={instance.instanceId}
              trackId={track.id}
              trackName={track.name}
              instance={instance}
              locked={track.locked}
              index={index}
              canMoveUp={index > 0}
              canMoveDown={index < track.fxRack.length - 1}
              dispatch={dispatch}
            />
          ))}
          <TrackFxPluginBrowser
            trackId={track.id}
            locked={track.locked}
            rackLength={track.fxRack.length}
            dispatch={dispatch}
          />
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
