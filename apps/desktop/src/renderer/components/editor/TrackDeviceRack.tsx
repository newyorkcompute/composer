"use client";

import { useRef } from "react";
import { trackInsertChainHeading } from "@/lib/editor/track-insert-ui";
import type { StoreAction, Track } from "@/lib/project";
import { TrackInsertChain } from "./track-list/TrackInsertChain";
import { TrackInsertWarningAlerts } from "./track-list/TrackInsertWarningAlerts";

type TrackDeviceRackProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
};

/** Bottom Ableton-style horizontal device / plugin rack for the focused track. */
export function TrackDeviceRack({
  track,
  dispatch,
  collapsed,
  onCollapsedChange,
}: TrackDeviceRackProps) {
  const firstToggleRef = useRef<HTMLButtonElement>(null);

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
      <TrackInsertWarningAlerts
        trackId={track.id}
        className="editor-device-rack-alerts"
      />
      <div className="editor-device-rack-body">
        <TrackInsertChain
          track={track}
          dispatch={dispatch}
          firstToggleRef={firstToggleRef}
          surface="rack"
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
