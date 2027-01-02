import { inputLevel } from "./input-level";
import { getRecordingInputId } from "./recording-input";

export class AudioRecorderPermissionDeniedError extends Error {
  constructor(message = "Composer can’t use the microphone. Allow it in your computer’s privacy settings.") {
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
  channels: Float32Array[];
  sampleRate: number;
  /** When the microphone picked up the first sample, on the `performance.now()` clock. */
  capturedAtMs: number;
};

/** Browsers clean up speech by default, which delays music and cuts parts of it out. */
const MUSIC_INPUT: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: { ideal: 2 },
};

/** For speech that has to be understood, also while the song plays from the speakers. */
export const SPEECH_INPUT: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

function mapGetUserMediaError(error: unknown): Error {
  if (!(error instanceof DOMException)) {
    return error instanceof Error ? error : new Error("Could not access microphone.");
  }
  if (error.name === "NotAllowedError") {
    return new AudioRecorderPermissionDeniedError();
  }
  if (error.name === "NotFoundError") {
    return new AudioRecorderDeviceMissingError();
  }
  if (error.name === "OverconstrainedError") {
    return new AudioRecorderDeviceMissingError(
      "The microphone chosen in Settings is not connected.",
    );
  }
  return error;
}

export type GetUserMedia = (constraints: MediaStreamConstraints) => Promise<MediaStream>;

/** Opens the microphone chosen in Settings, and asks for permission if needed. */
export async function openMicrophone(
  getUserMedia: GetUserMedia = (constraints) =>
    navigator.mediaDevices.getUserMedia(constraints),
  input = MUSIC_INPUT,
): Promise<MediaStream> {
  const inputId = getRecordingInputId();
  try {
    return await getUserMedia({
      audio: inputId ? { ...input, deviceId: { exact: inputId } } : input,
    });
  } catch (error) {
    throw mapGetUserMediaError(error);
  }
}

export function closeMicrophone(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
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
export function readMicrophone(
  stream: MediaStream,
  onChunk?: (chunk: CapturedChunk) => void,
): void {
  const [track] = stream.getAudioTracks();
  if (!track) throw new AudioRecorderDeviceMissingError();
  const { readable } = new MediaStreamTrackProcessor({
    track,
    maxBufferSize: MAX_WAITING_CHUNKS,
  });
  const capture = new WritableStream<AudioData>({
    write(data) {
      const channels = readChannels(data);
      inputLevel.add(channels);
      onChunk?.({
        channels,
        sampleRate: data.sampleRate,
        capturedAtMs: data.timestamp / 1000,
      });
      data.close();
    },
  });
  readable.pipeTo(capture).catch((error: unknown) => {
    console.warn("Microphone capture ended early", error);
  });
}

function readChannels(data: AudioData): Float32Array[] {
  return Array.from({ length: data.numberOfChannels }, (_, planeIndex) => {
    const channel = new Float32Array(data.numberOfFrames);
    data.copyTo(channel, { planeIndex, format: "f32-planar" });
    return channel;
  });
}
