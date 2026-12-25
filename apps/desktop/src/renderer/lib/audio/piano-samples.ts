import hardUrl from "@/assets/piano/hard.ogg?url";
import loudUrl from "@/assets/piano/loud.ogg?url";
import mediumUrl from "@/assets/piano/medium.ogg?url";
import softUrl from "@/assets/piano/soft.ogg?url";

/** Decoded at one rate everywhere, so playback and export use identical samples. */
export const PIANO_SAMPLE_RATE = 48_000;

/** One file per touch. Each layer is used up to its MIDI velocity, out of 127. */
const LAYERS = [
  { url: softUrl, maxVelocity: 48 },
  { url: mediumUrl, maxVelocity: 76 },
  { url: loudUrl, maxVelocity: 104 },
  { url: hardUrl, maxVelocity: 127 },
] as const;

/** Each file holds every third key from A0 to C8, back to back. */
const FIRST_PITCH = 21;
const PITCH_STEP = 3;
/** Seconds each key takes up in the file. Low strings ring longer. */
const KEY_SECONDS = [
  7, 7, 7, 6, 6, 6, 6, 6, 6, 5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 2, 2, 2,
] as const;
export const PIANO_FILE_SECONDS = KEY_SECONDS.reduce((sum, seconds) => sum + seconds, 0);

export type PianoRegion = {
  layer: number;
  /** The touches that the layer is for, from 0 to 1. The last one has no end. */
  minVelocity: number;
  maxVelocity: number;
  offsetSeconds: number;
  durationSeconds: number;
  /** Speed that tunes the recorded key to the wanted pitch. */
  playbackRate: number;
};

/** The recording closest to a note, by key and by how hard it is played (0 to 1). */
export function pianoRegion(pitch: number, velocity: number): PianoRegion {
  const nearest = Math.round((pitch - FIRST_PITCH) / PITCH_STEP);
  const key = Math.min(KEY_SECONDS.length - 1, Math.max(0, nearest));
  const last = LAYERS.length - 1;
  const found = LAYERS.findIndex(({ maxVelocity }) => velocity * 127 < maxVelocity + 0.5);
  const layer = found === -1 ? last : found;
  return {
    layer,
    minVelocity: layer === 0 ? 0 : (LAYERS[layer - 1]!.maxVelocity + 0.5) / 127,
    maxVelocity: layer === last ? Infinity : (LAYERS[layer]!.maxVelocity + 0.5) / 127,
    offsetSeconds: KEY_SECONDS.slice(0, key).reduce((sum, seconds) => sum + seconds, 0),
    durationSeconds: KEY_SECONDS[key]!,
    playbackRate: 2 ** ((pitch - (FIRST_PITCH + key * PITCH_STEP)) / 12),
  };
}

let layers: readonly AudioBuffer[] | null = null;
let loading: Promise<void> | null = null;

/** The decoded layers, or null until {@link loadPiano} finishes. */
export function pianoLayers(): readonly AudioBuffer[] | null {
  return layers;
}

/** Decode the recordings, once per window. A failed load is tried again on the next call. */
export function loadPiano(): Promise<void> {
  loading ??= decodeLayers().then(
    (decoded) => {
      layers = decoded;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

function decodeLayers(): Promise<AudioBuffer[]> {
  const context = new OfflineAudioContext(1, 1, PIANO_SAMPLE_RATE);
  return Promise.all(
    LAYERS.map(async ({ url }) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not read ${url} (${response.status})`);
      return context.decodeAudioData(await response.arrayBuffer());
    }),
  );
}
