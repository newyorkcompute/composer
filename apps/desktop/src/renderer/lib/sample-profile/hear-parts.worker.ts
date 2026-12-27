/// <reference lib="webworker" />

import { detectDrums, type DrumHit } from "@composer/listen/detect-drums";
import { hearBass } from "@composer/listen/hear-bass";
import type { HeardNote } from "@composer/listen/pitch-notes";

export interface HearPartsInput {
  /** At the pitch tracker's sample rate, or null when the sample has no bass. */
  bass: Float32Array | null;
  drums: { mono: Float32Array; sampleRate: number } | null;
}

export interface HeardParts {
  bass: HeardNote[];
  drums: DrumHit[];
}

self.onmessage = ({ data: { bass, drums } }: MessageEvent<HearPartsInput>) => {
  const parts: HeardParts = {
    bass: bass ? hearBass(bass) : [],
    drums: drums ? detectDrums(drums.mono, drums.sampleRate) : [],
  };
  self.postMessage(parts);
};
