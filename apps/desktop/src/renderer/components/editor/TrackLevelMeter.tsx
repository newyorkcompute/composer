"use client";

import { useEffect, useRef } from "react";
import {
  meterAnimationRunner,
  playbackEngine,
  type TrackMeterDisplay,
} from "@/lib/audio/playback-engine";

function meterRatio(value: number): string {
  return String(Math.max(0, Math.min(1, value)));
}

function paintMeter(root: HTMLDivElement, display: TrackMeterDisplay): void {
  root.style.setProperty("--meter-left", meterRatio(display.bars[0]));
  root.style.setProperty("--meter-right", meterRatio(display.bars[1]));
  root.style.setProperty("--meter-peak-left", meterRatio(display.peaks[0]));
  root.style.setProperty("--meter-peak-right", meterRatio(display.peaks[1]));
  root.dataset.clippedLeft = String(display.clipped[0]);
  root.dataset.clippedRight = String(display.clipped[1]);
}

export function TrackLevelMeter({
  trackId,
  trackName,
}: {
  trackId: string;
  trackName: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFrame = (deltaMs: number) => {
      const active = playbackEngine.advanceTrackMeter(trackId, deltaMs);
      const display = playbackEngine.getTrackMeterLevels(trackId);
      const root = rootRef.current;
      if (root && display) paintMeter(root, display);
      return playbackEngine.isPlaying() || active;
    };

    meterAnimationRunner.register(trackId, onFrame);
    return () => meterAnimationRunner.unregister(trackId);
  }, [trackId]);

  return (
    <div
      ref={rootRef}
      className="editor-track-meter"
      title={`${trackName} post-fader level`}
      aria-hidden
    >
      <div className="editor-track-meter-channel is-left">
        <span className="editor-track-meter-fill" />
        <span className="editor-track-meter-peak" />
      </div>
      <div className="editor-track-meter-channel is-right">
        <span className="editor-track-meter-fill" />
        <span className="editor-track-meter-peak" />
      </div>
    </div>
  );
}
