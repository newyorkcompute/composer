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

export type AudioCaptureSession = {
  pushChunk: (chunk: Float32Array) => void;
  getSampleRate: () => number;
  getChunks: () => Float32Array[];
  dispose: () => void;
};

export type AudioRecorderDeps = {
  getUserMedia?: (
    constraints: MediaStreamConstraints,
  ) => Promise<MediaStream>;
  createCaptureSession?: (
    stream: MediaStream,
  ) => Promise<AudioCaptureSession> | AudioCaptureSession;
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

async function defaultCreateCaptureSession(
  stream: MediaStream,
): Promise<AudioCaptureSession> {
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const mute = context.createGain();
  mute.gain.value = 0;
  const chunks: Float32Array[] = [];

  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));
  };

  // ScriptProcessor only fires when its output is in the graph. Route through a
  // muted gain so Chromium pulls buffers without speaker monitoring.
  source.connect(processor);
  processor.connect(mute);
  mute.connect(context.destination);
  await context.resume();

  return {
    pushChunk(chunk) {
      chunks.push(chunk);
    },
    getSampleRate: () => context.sampleRate,
    getChunks: () => chunks,
    dispose() {
      processor.onaudioprocess = null;
      processor.disconnect();
      mute.disconnect();
      source.disconnect();
      for (const track of stream.getTracks()) {
        track.stop();
      }
      void context.close();
    },
  };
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
      stream = await getUserMedia({ audio: true });
    } catch (error) {
      throw mapGetUserMediaError(error);
    }

    const createSession =
      this.deps.createCaptureSession ?? defaultCreateCaptureSession;
    try {
      this.session = await createSession(stream);
    } catch (error) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      throw error;
    }
  }

  stop(): Uint8Array {
    const session = this.session;
    if (!session) {
      throw new Error("Audio recording is not active.");
    }

    const chunks = session.getChunks();
    const sampleRate = session.getSampleRate();
    session.dispose();
    this.session = null;

    const sampleCount = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const channelData = new Float32Array(sampleCount);
    let offset = 0;
    for (const chunk of chunks) {
      channelData.set(chunk, offset);
      offset += chunk.length;
    }

    return encodeWavFromChannels({
      sampleRate,
      numberOfChannels: 1,
      channelData: [channelData],
    });
  }

  cancel(): void {
    if (!this.session) return;
    this.session.dispose();
    this.session = null;
  }
}
