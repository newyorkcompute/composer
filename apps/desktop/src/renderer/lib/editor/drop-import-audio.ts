import type { Beat } from "@composer/song";

export class AudioMetadataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioMetadataError";
  }
}

interface AudioDurationDependencies {
  createAudio?: () => HTMLAudioElement;
  fetchImpl?: typeof fetch;
  createAudioContext?: () => AudioContext;
}

function isValidDuration(duration: number): boolean {
  return Number.isFinite(duration) && duration > 0;
}

async function decodeDurationFromBytes(
  url: string,
  dependencies: AudioDurationDependencies,
): Promise<number> {
  const fetchImpl = dependencies.fetchImpl ?? fetch.bind(globalThis);
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new AudioMetadataError("Could not load audio file metadata.");
  }

  const context =
    dependencies.createAudioContext?.() ?? new AudioContext();
  try {
    const decoded = await context.decodeAudioData(
      await response.arrayBuffer(),
    );
    if (!isValidDuration(decoded.duration)) {
      throw new AudioMetadataError(
        "Could not decode audio file metadata.",
      );
    }
    return decoded.duration;
  } finally {
    await context.close().catch(() => undefined);
  }
}

export async function loadAudioDurationBeats(
  url: string,
  tempo: number,
  dependencies: AudioDurationDependencies = {},
): Promise<Beat> {
  const audio = dependencies.createAudio?.() ?? new Audio();
  const durationSeconds = await new Promise<number>((resolve, reject) => {
    let settled = false;
    const resolveOnce = (duration: number) => {
      if (settled) return;
      settled = true;
      resolve(duration);
    };
    const rejectOnce = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(
        error instanceof AudioMetadataError
          ? error
          : new AudioMetadataError(
              "Could not decode audio file metadata.",
            ),
      );
    };

    audio.onloadedmetadata = () => {
      if (isValidDuration(audio.duration)) {
        resolveOnce(audio.duration);
        return;
      }

      void decodeDurationFromBytes(url, dependencies)
        .then(resolveOnce)
        .catch(rejectOnce);
    };
    audio.onerror = () => {
      rejectOnce(new AudioMetadataError("Could not decode audio file."));
    };
    audio.preload = "metadata";
    audio.src = url;
    audio.load();
  });

  return (durationSeconds * tempo) / 60;
}
