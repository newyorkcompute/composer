"use client";

import { useCallback } from "react";
import { audioEngine } from "@/lib/audio/audio-engine";
import type { MeterFrame } from "@/lib/audio/meter-levels";
import { LevelMeter } from "./LevelMeter";

export function TrackLevelMeter({
  trackId,
  trackName,
}: {
  trackId: string;
  trackName: string;
}) {
  const readFrame = useCallback(
    (deltaMs: number): MeterFrame => {
      const moving = audioEngine.advanceMeter(trackId, deltaMs);
      return {
        display: audioEngine.getMeterLevels(trackId),
        active: audioEngine.isPlaying() || moving,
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
