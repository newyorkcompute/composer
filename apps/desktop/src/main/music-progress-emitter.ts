import type { WebContents } from "electron";

import {
  parseMusicProgressEvent,
  type MusicProgressEvent,
  type MusicProgressPhase,
} from "@composer/desktop/shared/music-progress-schema";

export type MusicProgressEmitter = {
  emit(phase: MusicProgressPhase, metrics?: {
    audioChunkCount?: number;
    decodedAudioBytes?: number;
  }): void;
  complete(): void;
  release(): void;
};

export function createMusicProgressEmitter(input: {
  sender: WebContents;
  requestId: string;
  channel: string;
}): MusicProgressEmitter {
  let released = false;
  let completed = false;

  const emit = (
    phase: MusicProgressPhase,
    metrics?: {
      audioChunkCount?: number;
      decodedAudioBytes?: number;
    },
  ): void => {
    if (released || completed) {
      return;
    }
    if (input.sender.isDestroyed()) {
      released = true;
      return;
    }

    const envelope: MusicProgressEvent = parseMusicProgressEvent({
      requestId: input.requestId,
      phase,
      ...(metrics?.audioChunkCount !== undefined
        ? { audioChunkCount: metrics.audioChunkCount }
        : {}),
      ...(metrics?.decodedAudioBytes !== undefined
        ? { decodedAudioBytes: metrics.decodedAudioBytes }
        : {}),
    });

    input.sender.send(input.channel, envelope);

    if (phase === "complete") {
      completed = true;
    }
  };

  return {
    emit,
    complete() {
      emit("complete");
      released = true;
    },
    release() {
      released = true;
    },
  };
}
