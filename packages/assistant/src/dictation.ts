import { CODEX_LISTENING_MODEL } from "./chat-models";

/** What the services listen in. More only makes the upload bigger. */
export const DICTATION_SAMPLE_RATE = 16_000;
export const DICTATION_MAX_SECONDS = 5 * 60;
/** Mono, with 16 bits for each sample. */
const WAV_BYTES_PER_SECOND = DICTATION_SAMPLE_RATE * 2;
/** Stopping takes a moment, so a recording can run a little over. */
export const DICTATION_MAX_WAV_BYTES = (DICTATION_MAX_SECONDS + 10) * WAV_BYTES_PER_SECOND;

export const DICTATION_MAX_NAMES = 80;
const MAX_NAME_CHARS = 60;

/** The services that turn speech into text, at list price. Claude can't. */
export const DICTATION_MODELS = {
  openai: { id: "gpt-transcribe", usdPerMinute: 0.0045 },
  // Google charges by the token, and gives this as what a minute comes to.
  gemini: { id: "gemini-transcribe-1", usdPerMinute: 0.0032 },
  // The ChatGPT plan pays.
  codex: { id: CODEX_LISTENING_MODEL, usdPerMinute: 0 },
} as const;
export type DictationProviderId = keyof typeof DICTATION_MODELS;

export function dictationUsd(providerId: DictationProviderId, wavBytes: number): number {
  return (wavBytes / WAV_BYTES_PER_SECOND / 60) * DICTATION_MODELS[providerId].usdPerMinute;
}

/** Words that people say to Composer and that are easily misheard. */
const MUSIC_WORDS = [
  "BPM",
  "MIDI",
  "EQ",
  "808",
  "hi-hat",
  "snare",
  "kick",
  "sub bass",
  "synth",
  "pluck",
  "pad",
  "arpeggio",
  "Rhodes",
  "lo-fi",
  "reverb",
  "sidechain",
  "bitcrusher",
  "de-esser",
  "flanger",
  "phaser",
  "stems",
  "Lyria",
  "ElevenLabs",
  "ACE Music",
  "Mureka",
  "Codex",
];

/**
 * How to spell what may be said, with the names in the song. OpenAI refuses the whole request
 * if one has a line break or an angle bracket.
 */
export function dictationVocabulary(names: readonly string[]): string[] {
  const cleaned = names.map((name) =>
    name.replace(/[<>\s]+/g, " ").trim().slice(0, MAX_NAME_CHARS),
  );
  return [...new Set([...MUSIC_WORDS, ...cleaned])].filter(Boolean);
}
