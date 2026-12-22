/// <reference lib="webworker" />

import { cutLayer, type CutLayerInput } from "./cut-layer";

self.onmessage = (event: MessageEvent<CutLayerInput>) => {
  const result = cutLayer(event.data);
  self.postMessage(result, [result.wav.buffer as ArrayBuffer]);
};
