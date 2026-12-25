import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { peakLevel } from "./input-level";
import {
  closeMicrophone,
  openMicrophone,
  readMicrophone,
  type CapturedChunk,
  type GetUserMedia,
} from "./microphone";

export type AudioCaptureSession = {
  chunks: readonly CapturedChunk[];
  dispose: () => void;
};

/** Part of a recording, on the `performance.now()` clock. */
export type RecordedStretch = { startMs: number; endMs: number };

export type AudioRecorderDeps = {
  /** How the browser should treat the sound. For music unless set. */
  input?: MediaTrackConstraints;
  getUserMedia?: GetUserMedia;
  createCaptureSession?: (stream: MediaStream) => AudioCaptureSession;
};

function defaultCreateCaptureSession(stream: MediaStream): AudioCaptureSession {
  const chunks: CapturedChunk[] = [];
  readMicrophone(stream, (chunk) => chunks.push(chunk));
  return { chunks, dispose: () => closeMicrophone(stream) };
}

/** Chunks used to time a take. A long one would mix in drift between device clocks. */
const TIMING_CHUNKS = 100;

/** When the first sample was picked up. Each chunk's own time is off by a few ms. */
function captureStartMs(chunks: readonly CapturedChunk[]): number {
  let elapsedMs = 0;
  const estimates = chunks.slice(0, TIMING_CHUNKS).map((chunk) => {
    const estimate = chunk.capturedAtMs - elapsedMs;
    elapsedMs += (frameCount(chunk) / chunk.sampleRate) * 1000;
    return estimate;
  });
  estimates.sort((a, b) => a - b);
  return estimates[Math.floor(estimates.length / 2)]!;
}

/**
 * Each channel from `startMs` on: earlier sound is dropped, a late start is silent. Runs to
 * the end of the recording unless `frames` is given, which also fills a short one with silence.
 */
function takeFrom(
  chunks: readonly CapturedChunk[],
  startMs: number,
  frames?: number,
): Float32Array[] {
  const [first] = chunks;
  if (!first) return [];
  const lateMs = captureStartMs(chunks) - startMs;
  const firstOffset = Math.round((lateMs / 1000) * first.sampleRate);
  const length =
    frames ?? chunks.reduce((total, chunk) => total + frameCount(chunk), firstOffset);
  if (length <= 0) return [];

  return first.channels.map((_, channelIndex) => {
    const take = new Float32Array(length);
    let offset = firstOffset;
    for (const chunk of chunks) {
      const kept = chunk.channels[channelIndex]?.subarray(
        Math.max(0, -offset),
        Math.max(0, length - offset),
      );
      if (kept?.length) take.set(kept, Math.max(0, offset));
      offset += frameCount(chunk);
    }
    return take;
  });
}

/** Chunks this close to a stretch of time may belong to it, as their times are rough. */
const CHUNK_TIME_MARGIN_MS = 100;

/**
 * Exactly `startMs` to `endMs`. Timed by the chunks picked up around then, so that clocks
 * drifting apart over a long recording do not move it.
 */
function takeBetween(
  chunks: readonly CapturedChunk[],
  { startMs, endMs }: RecordedStretch,
): Float32Array[] {
  const [first] = chunks;
  if (!first) return [];
  const nearby = chunks.filter(
    ({ capturedAtMs }) =>
      capturedAtMs >= startMs - CHUNK_TIME_MARGIN_MS &&
      capturedAtMs <= endMs + CHUNK_TIME_MARGIN_MS,
  );
  const frames = Math.round(((endMs - startMs) / 1000) * first.sampleRate);
  return nearby.length > 0
    ? takeFrom(nearby, startMs, frames)
    : [new Float32Array(frames)];
}

function frameCount({ channels }: CapturedChunk): number {
  return channels[0]?.length ?? 0;
}

/** -40 dB: far below the difference between the sides of a real stereo recording. */
const EMPTY_CHANNEL_LEVEL = 0.01;

/**
 * Keep stereo only when both channels matter. One microphone on a two-input interface
 * fills one channel, which would otherwise play from one side.
 */
function withoutEmptyChannels(channels: Float32Array[]): Float32Array[] {
  const peaks = channels.map(peakLevel);
  const threshold = Math.max(...peaks) * EMPTY_CHANNEL_LEVEL;
  const [first, ...rest] = channels.filter((_, index) => peaks[index]! >= threshold);
  if (!first) return [];
  const isMono = rest.every((channel) =>
    channel.every((sample, index) => Math.abs(sample - first[index]!) <= threshold),
  );
  return isMono ? [first] : [first, ...rest];
}

function encodeTake(
  chunks: readonly CapturedChunk[],
  cut: (chunks: readonly CapturedChunk[]) => Float32Array[],
): Uint8Array {
  const [first] = chunks;
  const channelData = withoutEmptyChannels(cut(chunks));
  if (!first || channelData.length === 0) {
    throw new Error("The recording was too short to keep.");
  }
  return encodeWavFromChannels({
    sampleRate: first.sampleRate,
    numberOfChannels: channelData.length,
    channelData,
  });
}

export class AudioRecorder {
  private session: AudioCaptureSession | null = null;
  private readonly deps: AudioRecorderDeps;

  constructor(deps: AudioRecorderDeps = {}) {
    this.deps = deps;
  }

  get isActive(): boolean {
    return this.session !== null;
  }

  /** `onMicrophoneLost` is called if the microphone goes away before the recording is stopped. */
  async start(onMicrophoneLost?: () => void): Promise<void> {
    if (this.session) return;

    const stream = await openMicrophone(this.deps.getUserMedia, this.deps.input);
    if (onMicrophoneLost) {
      // Closing the microphone ourselves does not fire this.
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", onMicrophoneLost, { once: true });
      }
    }
    const createSession =
      this.deps.createCaptureSession ?? defaultCreateCaptureSession;
    try {
      this.session = createSession(stream);
    } catch (error) {
      closeMicrophone(stream);
      throw error;
    }
  }

  /** Stop, and return a WAV of what was played from `startMs` on. */
  stop(startMs: number): Uint8Array {
    return encodeTake(this.finish(), (chunks) => takeFrom(chunks, startMs));
  }

  /** Stop, and return a WAV of each stretch, with silence where nothing was recorded. */
  stopInStretches(stretches: readonly RecordedStretch[]): Uint8Array[] {
    const recorded = this.finish();
    return stretches.map((stretch) =>
      encodeTake(recorded, (chunks) => takeBetween(chunks, stretch)),
    );
  }

  private finish(): readonly CapturedChunk[] {
    const session = this.session;
    if (!session) {
      throw new Error("Audio recording is not active.");
    }
    this.cancel();
    return session.chunks;
  }

  cancel(): void {
    if (!this.session) return;
    this.session.dispose();
    this.session = null;
  }
}
