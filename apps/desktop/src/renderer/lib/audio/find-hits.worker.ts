/// <reference lib="webworker" />

import { detectHits } from "@composer/listen/detect-hits";

export interface FindHitsInput {
  mono: Float32Array;
  sampleRate: number;
}

self.onmessage = ({ data }: MessageEvent<FindHitsInput>) => {
  self.postMessage(detectHits(data.mono, data.sampleRate));
};
