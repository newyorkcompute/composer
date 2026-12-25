/** Minimum decoded-byte delta before emitting another receiving-audio progress event. */
const MUSIC_RECEIVING_AUDIO_PROGRESS_MIN_BYTES = 256 * 1024;

/** Minimum elapsed time before emitting another receiving-audio progress event. */
const MUSIC_RECEIVING_AUDIO_PROGRESS_MIN_INTERVAL_MS = 200;

export type ReceivingAudioProgressMetrics = {
  audioChunkCount: number;
  decodedAudioBytes: number;
};

export function createReceivingAudioProgressThrottler(options?: {
  minBytesDelta?: number;
  minIntervalMs?: number;
  now?: () => number;
}): (metrics: ReceivingAudioProgressMetrics, emit: () => void) => void {
  const minBytesDelta =
    options?.minBytesDelta ?? MUSIC_RECEIVING_AUDIO_PROGRESS_MIN_BYTES;
  const minIntervalMs =
    options?.minIntervalMs ?? MUSIC_RECEIVING_AUDIO_PROGRESS_MIN_INTERVAL_MS;
  const now = options?.now ?? Date.now;

  let lastEmittedBytes = 0;
  let lastEmittedAt = 0;
  let hasEmitted = false;

  return (metrics, emit) => {
    const timestamp = now();
    const bytesDelta = metrics.decodedAudioBytes - lastEmittedBytes;
    if (
      !hasEmitted
      || bytesDelta >= minBytesDelta
      || timestamp - lastEmittedAt >= minIntervalMs
    ) {
      hasEmitted = true;
      lastEmittedBytes = metrics.decodedAudioBytes;
      lastEmittedAt = timestamp;
      emit();
    }
  };
}
