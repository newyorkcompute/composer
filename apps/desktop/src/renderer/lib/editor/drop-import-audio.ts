import type { Beat } from "@/lib/project";

export class AudioMetadataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioMetadataError";
  }
}

export async function loadAudioDurationBeats(
  url: string,
  tempo: number,
): Promise<Beat> {
  const audio = new Audio(url);
  const durationSeconds = await new Promise<number>((resolve, reject) => {
    audio.onloadedmetadata = () => {
      if (!audio.duration || !Number.isFinite(audio.duration) || audio.duration <= 0) {
        reject(new AudioMetadataError("Could not decode audio file metadata."));
        return;
      }
      resolve(audio.duration);
    };
    audio.onerror = () => {
      reject(new AudioMetadataError("Could not decode audio file."));
    };
  });

  return (durationSeconds * tempo) / 60;
}
