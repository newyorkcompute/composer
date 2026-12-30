/// <reference lib="webworker" />

import { measureMoments, type RenderedMix } from "./mix-sound";

self.onmessage = ({ data }: MessageEvent<RenderedMix>) => {
  self.postMessage(measureMoments(data));
};
