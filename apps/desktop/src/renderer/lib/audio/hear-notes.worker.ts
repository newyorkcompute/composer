/// <reference lib="webworker" />

import { findNotes, roundToKey } from "./pitch-notes";
import { trackPitch } from "./pitch-tracker";

self.onmessage = (event: MessageEvent<Float32Array>) => {
  self.postMessage(roundToKey(findNotes(trackPitch(event.data))));
};
