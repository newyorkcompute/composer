import { encodeWavFromChannels } from "@/lib/audio/encode-wav";

export class AudioRecorderPermissionDeniedError extends Error {
  constructor(message = "Microphone permission was denied.") {
    super(message);
    this.name = "AudioRecorderPermissionDeniedError";
  }
}

export class AudioRecorderDeviceMissingError extends Error {
  constructor(message = "No microphone input device is available.") {
    super(message);
    this.name = "AudioRecorderDeviceMissingError";
  }
}

export type CapturedChunk = {
  samples: Float32Array;
  sampleRate: number;
  /** When the microphone picked up the first sample, on the `performance.now()` clock. */
  capturedAtMs: number;
};

export type AudioCaptureSession = {
  chunks: readonly CapturedChunk[];
  dispose: () => void;
};

export type AudioRecorderDeps = {
  getUserMedia?: (
    constraints: MediaStreamConstraints,
  ) => Promise<MediaStream>;
  createCaptureSession?: (stream: MediaStream) => AudioCaptureSession;
};

/** Browsers clean up speech by default, which delays music and cuts parts of it out. */
const MUSIC_INPUT: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

function mapGetUserMediaError(error: unknown): Error {
  if (!(error instanceof DOMException)) {
    return error instanceof Error ? error : new Error("Could not access microphone.");
  }
  if (
    error.name === "NotAllowedError" ||
    error.name === "PermissionDeniedError"
  ) {
    return new AudioRecorderPermissionDeniedError();
  }
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
    return new AudioRecorderDeviceMissingError();
  }
  return error;
}

/** Chromium has this, but TypeScript's DOM types do not. */
declare const MediaStreamTrackProcessor: new (init: {
  track: MediaStreamTrack;
  maxBufferSize: number;
}) => { readable: ReadableStream<AudioData> };

/** Chunks held while the page is busy, about 10 seconds. Any more would be dropped. */
const MAX_WAITING_CHUNKS = 1000;

/**
 * Read the microphone directly rather than through an audio context: each chunk then
 * says when it was picked up, however long it took to get here.
 */
function defaultCreateCaptureSession(stream: MediaStream): AudioCaptureSession {
  const [track] = stream.getAudioTracks();
  if (!track) throw new AudioRecorderDeviceMissingError();
  const { readable } = new MediaStreamTrackProcessor({
    track,
    maxBufferSize: MAX_WAITING_CHUNKS,
  });
  const chunks: CapturedChunk[] = [];
  const capture = new WritableStream<AudioData>({
    write(data) {
      chunks.push({
        samples: mixToMono(data),
        sampleRate: data.sampleRate,
        capturedAtMs: data.timestamp / 1000,
      });
      data.close();
    },
  });
  readable.pipeTo(capture).catch((error: unknown) => {
    console.warn("Microphone capture ended early", error);
  });

  return {
    chunks,
    dispose() {
      for (const streamTrack of stream.getTracks()) streamTrack.stop();
    },
  };
}

function mixToMono(data: AudioData): Float32Array {
  const mono = new Float32Array(data.numberOfFrames);
  const channel = new Float32Array(data.numberOfFrames);
  for (let planeIndex = 0; planeIndex < data.numberOfChannels; planeIndex += 1) {
    data.copyTo(channel, { planeIndex, format: "f32-planar" });
    for (let index = 0; index < mono.length; index += 1) {
      mono[index]! += channel[index]! / data.numberOfChannels;
    }
  }
  return mono;
}

/** Chunks used to time a take. A long one would mix in drift between device clocks. */
const TIMING_CHUNKS = 100;

/** When the first sample was picked up. Each chunk's own time is off by a few ms. */
function captureStartMs(chunks: readonly CapturedChunk[]): number {
  let elapsedMs = 0;
  const estimates = chunks.slice(0, TIMING_CHUNKS).map((chunk) => {
    const estimate = chunk.capturedAtMs - elapsedMs;
    elapsedMs += (chunk.samples.length / chunk.sampleRate) * 1000;
    return estimate;
  });
  estimates.sort((a, b) => a - b);
  return estimates[Math.floor(estimates.length / 2)]!;
}

/** One take beginning at `startMs`: earlier sound is dropped, a late start is silent. */
function takeFrom(chunks: readonly CapturedChunk[], startMs: number): Float32Array {
  const [first] = chunks;
  if (!first) return new Float32Array(0);
  let offset = Math.round(((captureStartMs(chunks) - startMs) / 1000) * first.sampleRate);
  const length = chunks.reduce((total, { samples }) => total + samples.length, offset);
  const take = new Float32Array(Math.max(0, length));
  for (const { samples } of chunks) {
    const kept = samples.subarray(Math.max(0, -offset));
    if (kept.length > 0) take.set(kept, Math.max(0, offset));
    offset += samples.length;
  }
  return take;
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

  async start(): Promise<void> {
    if (this.session) return;

    const getUserMedia =
      this.deps.getUserMedia ??
      navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

    let stream: MediaStream;
    try {
      stream = await getUserMedia({ audio: MUSIC_INPUT });
    } catch (error) {
      throw mapGetUserMediaError(error);
    }

    const createSession =
      this.deps.createCaptureSession ?? defaultCreateCaptureSession;
    try {
      this.session = createSession(stream);
    } catch (error) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      throw error;
    }
  }

  /** Stop, and return a WAV of what was played from `startMs` on. */
  stop(startMs: number): Uint8Array {
    const session = this.session;
    if (!session) {
      throw new Error("Audio recording is not active.");
    }
    this.cancel();

    const [first] = session.chunks;
    const take = takeFrom(session.chunks, startMs);
    if (!first || take.length === 0) {
      throw new Error("The recording was too short to keep.");
    }
    return encodeWavFromChannels({
      sampleRate: first.sampleRate,
      numberOfChannels: 1,
      channelData: [take],
    });
  }

  cancel(): void {
    if (!this.session) return;
    this.session.dispose();
    this.session = null;
  }
}
