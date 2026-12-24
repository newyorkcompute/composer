/// <reference lib="webworker" />

import { retimeSamples, type RetimeInput } from "./retime-samples";

self.onmessage = (event: MessageEvent<RetimeInput>) => {
  retimeSamples(event.data).then(
    (channels) =>
      self.postMessage(
        channels,
        channels.map(({ buffer }) => buffer),
      ),
    // A rejected promise alone would never reach the page.
    reportError,
  );
};
