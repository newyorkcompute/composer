/**
 * Music audio provider identity and capability flags.
 *
 * Composer’s DAW loop (preview/apply, clips, progress) is provider-agnostic.
 * Concrete backends differ: ElevenLabs uses composition plans + song IDs;
 * Google Lyria 4 uses Interactions API turns (`previous_interaction_id`) and
 * has different duration floors (~45s for lyria-4) and no finetunes. ACE Music
 * only writes whole songs. Mureka also writes parts that fit a song. Codex writes
 * parts to an exact length, and needs no key.
 *
 * Lyria runs on the Gemini key. Unsupported capabilities throw
 * MusicCapabilityUnsupportedError.
 */
import { ELEVENLABS_MUSIC_MODEL_ID } from "@composer/song/music-generation-provenance";

import { ACE_MUSIC_MAX_MS, ACE_MUSIC_MIN_MS, ACE_MUSIC_MODEL_ID } from "./ace-music-limits";
import { CODEX_SOUND_MAX_MS, CODEX_SOUND_MIN_MS, CODEX_SOUND_MODEL_ID } from "./codex-sound-limits";
import { LYRIA_SONG_MODEL_ID } from "./lyria-limits";
import { MUREKA_MAX_MS, MUREKA_MIN_MS, MUREKA_MODEL_ID } from "./mureka-limits";

export const MUSIC_PROVIDER_IDS = ["elevenlabs", "lyria", "acemusic", "mureka", "codex"] as const;

export type MusicProviderId = (typeof MUSIC_PROVIDER_IDS)[number];

export const MUSIC_PROVIDER_NAMES: Record<MusicProviderId, string> = {
  elevenlabs: "ElevenLabs",
  lyria: "Google Lyria",
  acemusic: "ACE Music",
  mureka: "Mureka",
  codex: "ChatGPT Sound",
};

interface MusicModelName {
  name: string;
  /** Without the maker or the kind, for narrow places. */
  shortName: string;
}

/** Keyed by the exact model ID, so a new model does not compile until it is named here. */
const MUSIC_MODEL_NAMES: Record<
  | typeof ELEVENLABS_MUSIC_MODEL_ID
  | typeof LYRIA_SONG_MODEL_ID
  | typeof ACE_MUSIC_MODEL_ID
  | typeof MUREKA_MODEL_ID
  | typeof CODEX_SOUND_MODEL_ID,
  MusicModelName
> = {
  music_v2_5: { name: "ElevenLabs Music v2.5", shortName: "ElevenLabs v2.5" },
  "lyria-4": { name: "Google Lyria 4", shortName: "Lyria 4" },
  [ACE_MUSIC_MODEL_ID]: { name: "ACE Music v1.1 Preview", shortName: "ACE Music v1.1" },
  [MUREKA_MODEL_ID]: { name: "Mureka V9.6", shortName: "Mureka V9.6" },
  [CODEX_SOUND_MODEL_ID]: { name: "ChatGPT Sound", shortName: "ChatGPT Sound" },
};

/** The model each provider makes new music with. */
export const MUSIC_MODELS: Record<MusicProviderId, MusicModelName> = {
  elevenlabs: MUSIC_MODEL_NAMES[ELEVENLABS_MUSIC_MODEL_ID],
  lyria: MUSIC_MODEL_NAMES[LYRIA_SONG_MODEL_ID],
  acemusic: MUSIC_MODEL_NAMES[ACE_MUSIC_MODEL_ID],
  mureka: MUSIC_MODEL_NAMES[MUREKA_MODEL_ID],
  codex: MUSIC_MODEL_NAMES[CODEX_SOUND_MODEL_ID],
};

/** Active when the user has neither picked a provider nor saved a key. */
export const DEFAULT_MUSIC_PROVIDER_ID: MusicProviderId = "elevenlabs";

/** Until the user picks a provider, the first of these with a key is active. */
export const MUSIC_PROVIDER_PREFERENCE: readonly MusicProviderId[] = [
  "lyria",
  "elevenlabs",
  "acemusic",
  "mureka",
  "codex",
];

export type MusicProviderCapability =
  | "promptGenerate"
  | "compositionPlan"
  | "inpaint"
  | "referenceConditioning"
  | "stemSeparation"
  | "addLayer"
  | "score"
  | "finetunes"
  | "progressStreaming"
  | "multiTurnEdit";

export interface MusicProviderDurationLimits {
  /** Inclusive minimum generation length in milliseconds. */
  minMs: number;
  /** Inclusive maximum generation length in milliseconds. */
  maxMs: number;
  /**
   * Longest audio Composer requests from a prompt alone.
   * Providers may allow longer on plan or multi-turn paths.
   */
  promptPathMaxMs: number;
}

export interface MusicProviderCapabilities {
  promptGenerate: boolean;
  compositionPlan: boolean;
  inpaint: boolean;
  referenceConditioning: boolean;
  stemSeparation: boolean;
  /** Writes one new part that fits a mix, returned on its own. */
  addLayer: boolean;
  /** Builds new music around written chords and a melody. */
  score: boolean;
  finetunes: boolean;
  /** Detailed SSE / incremental progress while audio arrives. */
  progressStreaming: boolean;
  /**
   * Provider-native multi-turn edit chain (e.g. Lyria `previous_interaction_id`).
   * Distinct from ElevenLabs plan-based inpaint.
   */
  multiTurnEdit: boolean;
  duration: MusicProviderDurationLimits;
}

/** ElevenLabs Music v2.5. */
export const ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES: MusicProviderCapabilities =
  {
    promptGenerate: true,
    compositionPlan: true,
    inpaint: true,
    referenceConditioning: true,
    stemSeparation: true,
    addLayer: false,
    score: false,
    finetunes: true,
    progressStreaming: true,
    multiTurnEdit: false,
    duration: {
      minMs: 3_000,
      maxMs: 600_000,
      promptPathMaxMs: 600_000,
    },
  };

/**
 * Lyria Interactions API (`lyria-4`).
 * @see https://aistudio.google.com/docs/music-generation
 */
export const LYRIA_MUSIC_PROVIDER_CAPABILITIES: MusicProviderCapabilities = {
  promptGenerate: true,
  compositionPlan: false,
  inpaint: true,
  referenceConditioning: true,
  stemSeparation: false,
  addLayer: true,
  score: false,
  finetunes: false,
  progressStreaming: false,
  multiTurnEdit: true,
  duration: {
    minMs: 45_000,
    maxMs: 300_000,
    promptPathMaxMs: 300_000,
  },
};

/** @see https://acemusic.ai/api-docs/generate-song/ */
export const ACE_MUSIC_PROVIDER_CAPABILITIES: MusicProviderCapabilities = {
  promptGenerate: true,
  compositionPlan: false,
  inpaint: false,
  referenceConditioning: false,
  stemSeparation: false,
  addLayer: false,
  score: true,
  finetunes: false,
  progressStreaming: false,
  multiTurnEdit: false,
  duration: {
    minMs: ACE_MUSIC_MIN_MS,
    maxMs: ACE_MUSIC_MAX_MS,
    promptPathMaxMs: ACE_MUSIC_MAX_MS,
  },
};

/**
 * New songs come from V9.6 and parts from V8. Its API can also change and extend songs, which
 * Composer does not use.
 * @see https://platform.mureka.ai/pricing
 */
export const MUREKA_MUSIC_PROVIDER_CAPABILITIES: MusicProviderCapabilities = {
  promptGenerate: true,
  compositionPlan: false,
  inpaint: false,
  referenceConditioning: false,
  stemSeparation: false,
  addLayer: true,
  score: false,
  finetunes: false,
  progressStreaming: false,
  multiTurnEdit: false,
  duration: {
    minMs: MUREKA_MIN_MS,
    maxMs: MUREKA_MAX_MS,
    promptPathMaxMs: MUREKA_MAX_MS,
  },
};

/** Instrumental music and sounds on the user's ChatGPT plan. It can't sing. */
export const CODEX_SOUND_PROVIDER_CAPABILITIES: MusicProviderCapabilities = {
  promptGenerate: true,
  compositionPlan: false,
  inpaint: false,
  referenceConditioning: false,
  stemSeparation: false,
  addLayer: false,
  score: false,
  finetunes: false,
  progressStreaming: false,
  multiTurnEdit: false,
  duration: {
    minMs: CODEX_SOUND_MIN_MS,
    maxMs: CODEX_SOUND_MAX_MS,
    promptPathMaxMs: CODEX_SOUND_MAX_MS,
  },
};

export const MUSIC_PROVIDER_CAPABILITIES: Record<
  MusicProviderId,
  MusicProviderCapabilities
> = {
  elevenlabs: ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
  lyria: LYRIA_MUSIC_PROVIDER_CAPABILITIES,
  acemusic: ACE_MUSIC_PROVIDER_CAPABILITIES,
  mureka: MUREKA_MUSIC_PROVIDER_CAPABILITIES,
  codex: CODEX_SOUND_PROVIDER_CAPABILITIES,
};

/** Longest song any provider writes from a prompt. */
export const MAX_PROMPT_MUSIC_LENGTH_MS = Math.max(
  ...Object.values(MUSIC_PROVIDER_CAPABILITIES).map(
    ({ duration }) => duration.promptPathMaxMs,
  ),
);

export interface MusicProviderStatus {
  /** The provider the user picked, or else the preferred one that can be used. */
  activeProviderId: MusicProviderId;
  /** Providers that can be used: they have a saved key or a plan, or Composer credits pay for them. */
  configuredProviderIds: readonly MusicProviderId[];
  /** Those of them that only write new songs from a prompt, because credits pay and there is no key. */
  newSongsOnlyIds?: readonly MusicProviderId[];
}

/**
 * The provider for a job: the active one if it can do it, or else another that
 * can and has a key. Null when no key covers the job.
 */
export function musicProviderFor(
  status: MusicProviderStatus,
  capability: MusicProviderCapability,
): MusicProviderId | null {
  return musicProvidersFor(status, capability)[0] ?? null;
}

/** All that can do a job, the one to ask first at the front. */
export function musicProvidersFor(
  { activeProviderId, configuredProviderIds, newSongsOnlyIds }: MusicProviderStatus,
  capability: MusicProviderCapability,
): MusicProviderId[] {
  return [...new Set([activeProviderId, ...configuredProviderIds])].filter(
    (id) =>
      (capability === "promptGenerate" || !newSongsOnlyIds?.includes(id)) &&
      musicProviderSupports(MUSIC_PROVIDER_CAPABILITIES[id], capability),
  );
}

/**
 * The longest ElevenLabs song that credits pay for. Its reply comes in one piece, and Node closes
 * a connection that stays silent for five minutes, when the song may already be paid for.
 */
export const ELEVENLABS_CREDITS_MAX_MS = 300_000;

/** The longest song that the active provider writes from a prompt. */
export function maxPromptMusicMs({ activeProviderId, newSongsOnlyIds }: MusicProviderStatus): number {
  const { promptPathMaxMs } = MUSIC_PROVIDER_CAPABILITIES[activeProviderId].duration;
  return newSongsOnlyIds?.includes(activeProviderId)
    ? Math.min(promptPathMaxMs, ELEVENLABS_CREDITS_MAX_MS)
    : promptPathMaxMs;
}

/** What to tell the user when no saved key covers a job. */
export function missingMusicProviderMessage(
  capability: MusicProviderCapability,
): string {
  const names = MUSIC_PROVIDER_IDS.filter((id) =>
    musicProviderSupports(MUSIC_PROVIDER_CAPABILITIES[id], capability),
  ).map((id) => MUSIC_PROVIDER_NAMES[id]);
  return `Only ${names.join(" or ")} can do this, and it has no key yet. Add one under Settings → API keys.`;
}

const LYRIA_USD_PER_REQUEST = 0.1;
/** For a song of any length. */
const ACE_MUSIC_USD_PER_SONG = 0.15;
/** With the lyrics given, or for an instrumental. */
const MUREKA_USD_PER_SONG = 0.15;
const MUREKA_USD_PER_PART = 0.09;
/** The API's list price. A subscription's included minutes come off it. */
const ELEVENLABS_USD_PER_MINUTE = 0.15;

interface MusicJob {
  lengthMs?: number;
  requests?: number;
  /** One new part for a song, which Mureka has its own price for. */
  isPart?: boolean;
  /** Paid with Composer credits, which are worth a cent each. */
  inCredits?: boolean;
}

/** What a job costs at list price, or null where the service publishes no price or a plan pays. */
export function musicUsd(
  providerId: MusicProviderId,
  { lengthMs, requests = 1, isPart }: MusicJob = {},
): number | null {
  if (providerId === "lyria") return LYRIA_USD_PER_REQUEST * requests;
  if (providerId === "acemusic") return ACE_MUSIC_USD_PER_SONG * requests;
  if (providerId === "mureka") return (isPart ? MUREKA_USD_PER_PART : MUREKA_USD_PER_SONG) * requests;
  if (providerId === "codex") return null;
  return lengthMs === undefined ? null : (lengthMs / 60_000) * ELEVENLABS_USD_PER_MINUTE;
}

export function musicPrice(providerId: MusicProviderId, job?: MusicJob): string | null {
  const usd = musicUsd(providerId, job);
  if (usd !== null && job?.inCredits) return `${Number((usd * 100).toFixed(1))} credits`;
  return usd === null ? null : `about $${Math.max(0.01, usd).toFixed(2)}`;
}

/** What new music costs, in the service's own unit, such as "$0.15 a minute". */
export function musicRate(providerId: MusicProviderId, { inCredits }: { inCredits: boolean }): string {
  if (providerId === "codex") return "In your plan";
  const usd = musicUsd(providerId, { lengthMs: 60_000 }) ?? 0;
  const amount = inCredits ? `${Math.round(usd * 100)} credits` : `$${usd.toFixed(2)}`;
  return `${amount} ${providerId === "elevenlabs" ? "a minute" : "a song"}`;
}

/** Says which service did a job, and what it cost where that is known. */
export function madeWith(
  providerId: MusicProviderId,
  job?: MusicJob,
): string {
  return [MUSIC_PROVIDER_NAMES[providerId], musicPrice(providerId, job)]
    .filter(Boolean)
    .join(" · ");
}

export function musicProviderSupports(
  capabilities: MusicProviderCapabilities,
  capability: MusicProviderCapability,
): boolean {
  return capabilities[capability] === true;
}
