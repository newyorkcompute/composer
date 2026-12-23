/// <reference lib="webworker" />

import { stretchSamples, type StretchInput } from "./stretch-samples";

self.onmessage = (event: MessageEvent<StretchInput>) => {
  stretchSamples(event.data).then(
    (channels) =>
      self.postMessage(
        channels,
        channels.map(({ buffer }) => buffer),
      ),
    // A rejected promise alone would never reach the page.
    reportError,
  );
};
