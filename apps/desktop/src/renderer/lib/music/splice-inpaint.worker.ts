/// <reference lib="webworker" />

import { spliceEditedRangeToWav } from "./splice-edited-range-to-wav";
import type { SpliceEditedRangeInput } from "./splice-edited-range";

self.onmessage = (event: MessageEvent<SpliceEditedRangeInput>) => {
  const wav = spliceEditedRangeToWav(event.data);
  self.postMessage(wav, [wav.buffer as ArrayBuffer]);
};
