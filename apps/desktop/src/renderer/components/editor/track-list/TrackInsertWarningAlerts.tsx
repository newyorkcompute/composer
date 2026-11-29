"use client";

import { dismissTrackInsertWarning } from "@/lib/audio/track-insert-warning-store";
import { useTrackInsertWarnings } from "./useTrackInsertWarnings";

type TrackInsertWarningAlertsProps = {
  trackId: string;
  className?: string;
};

/** Dismissible insert runtime alerts shared by the docked rack and FX popover. */
export function TrackInsertWarningAlerts({
  trackId,
  className = "editor-track-inserts-alerts",
}: TrackInsertWarningAlertsProps) {
  const warnings = useTrackInsertWarnings(trackId);
  if (warnings.length === 0) return null;

  return (
    <div className={className} role="presentation">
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
            onClick={() => dismissTrackInsertWarning(trackId, warning.slot)}
            aria-label={`Dismiss ${warning.slot} warning`}
          >
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
}
