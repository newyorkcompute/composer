"use client";

import { useCallback } from "react";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { LevelMeter, type MeterFrame } from "./LevelMeter";

export function TrackLevelMeter({
  trackId,
  trackName,
}: {
  trackId: string;
  trackName: string;
}) {
  const readFrame = useCallback(
    (deltaMs: number): MeterFrame => {
      const moving = playbackEngine.advanceTrackMeter(trackId, deltaMs);
      return {
        display: playbackEngine.getTrackMeterLevels(trackId),
        active: playbackEngine.isPlaying() || moving,
      };
    },
    [trackId],
  );

  return (
    <LevelMeter
      meterId={trackId}
      readFrame={readFrame}
      title={`${trackName} post-fader level`}
      className="editor-track-meter"
    />
  );
}
