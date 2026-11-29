"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";
import {
  dismissTrackInsertWarning,
  getTrackInsertWarnings,
  subscribeTrackInsertWarnings,
} from "@/lib/audio/track-insert-warning-store";
import { trackInsertChainHeading } from "@/lib/editor/track-insert-ui";
import type { StoreAction, Track } from "@/lib/project";
import { TrackInsertChain } from "./track-list/TrackInsertChain";

type TrackDeviceRackProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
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

/** Bottom Ableton-style horizontal device / plugin rack for the focused track. */
export function TrackDeviceRack({
  track,
  dispatch,
  collapsed,
  onCollapsedChange,
}: TrackDeviceRackProps) {
  const firstToggleRef = useRef<HTMLButtonElement>(null);
  const warnings = useTrackWarnings(track.id);

  if (collapsed) {
    return (
      <div className="editor-device-rack is-collapsed">
        <button
          type="button"
          className="editor-device-rack-reveal"
          onClick={() => onCollapsedChange(false)}
          aria-expanded={false}
          aria-controls="editor-device-rack-panel"
        >
          Devices · {track.name}
        </button>
      </div>
    );
  }

  return (
    <section
      id="editor-device-rack-panel"
      className="editor-device-rack"
      aria-label={`${track.name} devices`}
    >
      <header className="editor-device-rack-header">
        <div className="editor-device-rack-heading">
          <h2 className="editor-device-rack-title">{track.name}</h2>
          <p className="editor-device-rack-chain">{trackInsertChainHeading()}</p>
          {track.locked ? (
            <p className="editor-device-rack-locked" role="note">
              Track is locked. Inserts are read-only.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          className="editor-device-rack-collapse"
          onClick={() => onCollapsedChange(true)}
          aria-expanded={true}
          aria-controls="editor-device-rack-panel"
          aria-label="Collapse device rack"
        >
          Collapse
        </button>
      </header>
      {warnings.length > 0 ? (
        <div className="editor-device-rack-alerts" role="presentation">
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
      <div className="editor-device-rack-body">
        <TrackInsertChain
          track={track}
          dispatch={dispatch}
          firstToggleRef={firstToggleRef}
        />
      </div>
      {!track.locked ? (
        <p className="editor-device-rack-footnote">
          Drag knobs vertically · changes apply on release
        </p>
      ) : null}
    </section>
  );
}
