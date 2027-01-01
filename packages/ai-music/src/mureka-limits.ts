/** From https://platform.mureka.ai/docs/api/operations/post-v1-song-generate.html */
export const MUREKA_MODEL_ID = "mureka-9.6" as const;
/** Mureka writes at least this much. Cut shorter parts out of it. */
export const MUREKA_MIN_MS = 120_000;
export const MUREKA_MAX_MS = 300_000;
/** For the description of the music. Lyrics come on top. */
export const MUREKA_MAX_PROMPT_LENGTH = 1_024;

/** V9.6 only writes whole songs, so parts come from the model before it. */
export const MUREKA_PART_MODEL_ID = "mureka-8" as const;

/** What Mureka can write to go with a song, and the names that say so. The first match counts. */
const PART_TYPES = [
  ["Percussion", /\b(percussion|shakers?|tambourines?|congas?|bongos?|claps?|cowbells?|maracas)\b/],
  ["Drums", /\b(drums?|drumkit|breakbeats?|beat|kicks?|snares?|hi ?hats?|hats?|cymbals?)\b/],
  ["Woodwinds", /\b(woodwinds?|sax(ophones?)?|flutes?|clarinets?|oboes?|bassoons?)\b/],
  ["Bass", /\b(bass(es|line)?|808s?)\b/],
  ["Guitar", /\b(guitars?|ukuleles?|banjos?|mandolins?)\b/],
  ["Keyboard", /\b(keys|keyboards?|pianos?|rhodes|wurlitzer|organs?|clavinet|harpsichord)\b/],
  ["Strings", /\b(strings?|violins?|violas?|cellos?|fiddles?)\b/],
  ["Brass", /\b(brass|trumpets?|trombones?|horns?|tubas?)\b/],
  ["Synth", /\b(synths?|synthesizers?|pads?|arps?|arpeggios?|plucks?)\b/],
  ["FX", /\b(fx|effects?|risers?|sweeps?|impacts?)\b/],
] as const;

export type MurekaPartType = (typeof PART_TYPES)[number][0];

/** The kind of part that Mureka calls this, such as "Keyboard" for a Rhodes. Null for one it doesn't offer. */
export function murekaPartType(part: string): MurekaPartType | null {
  const name = part.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  return PART_TYPES.find(([, pattern]) => pattern.test(name))?.[0] ?? null;
}
