import { MusicGenerationError } from "@composer/ai-music/errors";
import { isDrumName, type Track } from "@composer/song";
import { getInstrument } from "@composer/song/instruments";

import { decodeChannels } from "@/lib/music/decode-asset-channels";
import { isVocalName } from "@/lib/music/layer-mix";
import { splitSamples } from "@/lib/stems/split-on-computer";
import { STEM_SAMPLE_RATE, type StereoAudio } from "@/lib/stems/split-stems";

/** The parts that the stem model can tell apart. The rest all ends up in one stem. */
export type LayerStem = "Drums" | "Bass" | "Vocals";

/** Below this share of the sound, the stem is only what leaked into it. */
const MIN_SHARE = 0.01;
/** How much more of the sound the stem has to be than it was before the part was added. */
const MIN_GROWTH = 4;

/** The stem that a part with this name ends up in, if it has one. */
export function layerStem(name: string): LayerStem | null {
  if (isDrumName(name)) return "Drums";
  if (isVocalName(name)) return "Vocals";
  return /\b(bass(es|line)?|808s?)\b/i.test(name.replace(/[^a-z0-9]+/gi, " ")) ? "Bass" : null;
}

function holdsStem(track: Track, stem: LayerStem): boolean {
  const names = [track.name, ...track.clips.map(({ name }) => name)];
  if (track.kind === "midi") names.push(getInstrument(track.instrumentId).category);
  return names.some((name) => layerStem(name) === stem);
}

/**
 * The stem to take a new part from when Google won't return it alone. Null when the model can't tell the
 * part from the rest, or when `tracks`, which Lyria hears, already have such a part: both would come out.
 */
export function splittableStem(
  part: string,
  { tracks, otherParts }: { tracks: readonly Track[]; otherParts: string },
): LayerStem | null {
  const stem = layerStem(part);
  if (!stem || tracks.some((track) => holdsStem(track, stem))) return null;
  // Tracks with a voice are left out of what Lyria hears, but can still be named here.
  if (stem !== "Vocals" && otherParts.split(/,|\band\b/).some((other) => layerStem(other) === stem)) return null;
  return stem;
}

function energy(channels: readonly Float32Array[]): number {
  let sum = 0;
  for (const channel of channels) for (const sample of channel) sum += sample * sample;
  return sum / channels.length;
}

async function decodeStereo(file: Uint8Array): Promise<StereoAudio> {
  const [left, right] = await decodeChannels(file.slice().buffer as ArrayBuffer, STEM_SAMPLE_RATE);
  return [left!, right ?? left!.slice()];
}

/** One stem of the audio, and how much of the sound it is, from 0 to 1. */
async function takeStem(file: Uint8Array, stem: LayerStem) {
  const audio = await decodeStereo(file);
  const whole = energy(audio);
  const stems = await splitSamples(audio);
  const { wav } = stems.find(({ label }) => label === stem)!;
  return { wav, share: energy(await decodeStereo(wav)) / Math.max(whole, Number.EPSILON) };
}

/**
 * Takes a new part out of Lyria's version of the song, on this computer. `mix` is the song without the
 * part: names don't tell that a loop has drums in it, so this checks that the stem is new.
 */
export async function splitLayer(
  { mix, arrangement, stem }: { mix: Uint8Array; arrangement: Uint8Array; stem: LayerStem },
): Promise<Uint8Array> {
  const name = stem.toLowerCase();
  const after = await takeStem(arrangement, stem);
  if (after.share < MIN_SHARE) throw new MusicGenerationError(`There were no clear ${name} in it.`);

  const before = await takeStem(mix, stem);
  if (after.share < before.share * MIN_GROWTH) {
    throw new MusicGenerationError(
      `The song already has ${name}, and the new ones can't be told from them.`,
    );
  }
  return after.wav;
}
