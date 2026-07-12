"use client";

import { useEffect, useRef } from "react";
import {
  meterAnimationRunner,
  playbackEngine,
  type TrackMeterDisplay,
} from "@/lib/audio/playback-engine";

function meterPercent(value: number): string {
  return `${Math.max(0, Math.min(1, value)) * 100}%`;
}

function paintMeter(root: HTMLDivElement, display: TrackMeterDisplay): void {
  root.style.setProperty("--meter-left", meterPercent(display.bars[0]));
  root.style.setProperty("--meter-right", meterPercent(display.bars[1]));
  root.style.setProperty("--meter-peak-left", meterPercent(display.peaks[0]));
  root.style.setProperty("--meter-peak-right", meterPercent(display.peaks[1]));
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
