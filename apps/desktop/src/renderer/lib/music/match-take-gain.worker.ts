/// <reference lib="webworker" />

import { matchTakeGain, type MatchTakeGainInput } from "./match-take-gain";

self.onmessage = (event: MessageEvent<MatchTakeGainInput>) => {
  self.postMessage(matchTakeGain(event.data));
};
