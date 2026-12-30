/// <reference lib="webworker" />

import { measureMoments, type RenderedMoments } from "./mix-sound";

self.onmessage = ({ data }: MessageEvent<RenderedMoments>) => {
  self.postMessage(measureMoments(data));
};
