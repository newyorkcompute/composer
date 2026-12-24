/// <reference lib="webworker" />

import { findNotes, roundToKey } from "@composer/listen/pitch-notes";
import { trackPitch } from "@composer/listen/pitch-tracker";

self.onmessage = (event: MessageEvent<Float32Array>) => {
  self.postMessage(roundToKey(findNotes(trackPitch(event.data))));
};
