"use client";

import { MASTER_CHANNEL_NAME } from "@composer/song/mix-channels";
import { EditorButton, trackHeaderClassName } from "@/components/ui/editor-chrome";
import { getTrackRowDensity } from "@/lib/editor/track-list";

/** The header beside the curves of the whole mix. Its fader and buttons are right below, in the footer. */
export function MasterRow({
  isSelected,
  trackRowHeight,
  onOpenDevices,
}: {
  isSelected: boolean;
  trackRowHeight: number;
  onOpenDevices: () => void;
}) {
  return (
    <div
      className={trackHeaderClassName({
        selected: isSelected,
        inaudible: false,
        density: getTrackRowDensity(trackRowHeight),
      })}
      style={{
        "--track-row-height": `${trackRowHeight}px`,
        "--track-accent": "var(--color-uncolored)",
      }}
      role="group"
      aria-label={`${MASTER_CHANNEL_NAME} automation`}
    >
      <div className="editor-track-color-bar" aria-hidden />
      <div className="editor-track-identity">
        <div className="editor-track-name-row">
          <span className="editor-track-name">{MASTER_CHANNEL_NAME}</span>
        </div>
      </div>
      <EditorButton
        editor="row-select"
        onClick={onOpenDevices}
        aria-label={`Select ${MASTER_CHANNEL_NAME}`}
      />
    </div>
  );
}
