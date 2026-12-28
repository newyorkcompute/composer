import type { TrackSample } from "@composer/song";
import { CUT_FADE_SECONDS } from "@composer/desktop/shared/audio-clip-playback-timing";
import { assetByteCache } from "./asset-byte-cache";
import { getOrCreate } from "./get-or-create";

interface SampleSound {
  assetPath: string;
  loading: Promise<AudioBuffer>;
  /** Null until it is loaded. */
  audio: AudioBuffer | null;
}

/** The samples of the song, ready to play. */
const sounds = new Map<string, SampleSound>();

/** Whole files, as long as something else still holds them. Slices of one often load in a row. */
const files = new Map<string, WeakRef<AudioBuffer>>();
const loadingFiles = new Map<string, Promise<AudioBuffer>>();

/** The same for samples that sound the same. Another song can have another file at the same path. */
export function sampleSoundKey({ assetPath, part }: TrackSample, sampleRate: number): string {
  return JSON.stringify([assetByteCache.getNamespace(), sampleRate, assetPath, part]);
}

/** Decodes a sample at the rate it will be played at, so that its own key plays it untouched. */
export function loadSampleSound(sample: TrackSample, sampleRate: number): Promise<AudioBuffer> {
  const key = sampleSoundKey(sample, sampleRate);
  return getOrCreate(sounds, key, () => {
    const sound: SampleSound = {
      assetPath: sample.assetPath,
      audio: null,
      loading: loadFile(sample.assetPath, sampleRate).then((file) => {
        sound.audio = cutSample(file, sample.part);
        return sound.audio;
      }),
    };
    // The next one to ask gets another try.
    sound.loading.catch(() => sounds.delete(key));
    return sound;
  }).loading;
}

/** Null while it isn't loaded. */
export function sampleSound(sample: TrackSample, sampleRate: number): AudioBuffer | null {
  return sounds.get(sampleSoundKey(sample, sampleRate))?.audio ?? null;
}

/** Lets go of the sounds of all other files. */
export function keepSampleSounds(assetPaths: ReadonlySet<string>): void {
  for (const [key, { assetPath }] of sounds) {
    if (!assetPaths.has(assetPath)) sounds.delete(key);
  }
}

function loadFile(assetPath: string, sampleRate: number): Promise<AudioBuffer> {
  const namespace = assetByteCache.getNamespace();
  const key = JSON.stringify([namespace, sampleRate, assetPath]);
  const known = files.get(key)?.deref();
  if (known) return Promise.resolve(known);
  return getOrCreate(loadingFiles, key, async () => {
    try {
      const bytes = await assetByteCache.fetchBytes(namespace, assetPath);
      const file = await new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes);
      files.set(key, new WeakRef(file));
      return file;
    } finally {
      loadingFiles.delete(key);
    }
  });
}

function cutSample(file: AudioBuffer, part: TrackSample["part"]): AudioBuffer {
  if (!part) return file;
  const { numberOfChannels, sampleRate } = file;
  const channels = Array.from({ length: numberOfChannels }, (_, channel) =>
    cutChannel(file.getChannelData(channel), sampleRate, part),
  );
  const cut = new AudioBuffer({ numberOfChannels, length: channels[0]!.length, sampleRate });
  channels.forEach((samples, channel) => cut.copyToChannel(samples, channel));
  return cut;
}

/** The part of a recording, with a short fade wherever it cuts into the sound. */
export function cutChannel(
  samples: Float32Array,
  sampleRate: number,
  { startSeconds, endSeconds, isReversed }: NonNullable<TrackSample["part"]>,
): Float32Array<ArrayBuffer> {
  const start = Math.min(samples.length - 1, Math.round(startSeconds * sampleRate));
  const end = Math.min(samples.length, Math.max(start + 1, Math.round(endSeconds * sampleRate)));
  const part = new Float32Array(samples.subarray(start, end));
  const fade = Math.min(Math.round(CUT_FADE_SECONDS * sampleRate), Math.floor(part.length / 2));
  for (let frame = 0; frame < fade; frame += 1) {
    if (start > 0) part[frame]! *= frame / fade;
    if (end < samples.length) part[part.length - 1 - frame]! *= frame / fade;
  }
  return isReversed ? part.reverse() : part;
}
