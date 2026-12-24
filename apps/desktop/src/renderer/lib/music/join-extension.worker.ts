/// <reference lib="webworker" />

import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import {
  joinExtension,
  type JoinedExtension,
  type JoinExtensionInput,
} from "./join-extension";

export type JoinedExtensionFile = Omit<JoinedExtension, "channelData"> & {
  wav: Uint8Array;
};

self.onmessage = (event: MessageEvent<JoinExtensionInput>) => {
  const { channelData, ...joined } = joinExtension(event.data);
  const wav = encodeWavFromChannels({
    sampleRate: event.data.sampleRate,
    numberOfChannels: channelData.length,
    channelData,
  });
  const file: JoinedExtensionFile = { ...joined, wav };
  self.postMessage(file, [wav.buffer as ArrayBuffer]);
};
