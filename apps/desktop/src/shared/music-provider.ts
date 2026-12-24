/**
 * Music audio provider identity and capability flags.
 *
 * Composer’s DAW loop (preview/apply, clips, progress) is provider-agnostic.
 * Concrete backends differ: ElevenLabs uses composition plans + song IDs;
 * Google Lyria 4 uses Interactions API turns (`previous_interaction_id`) and
 * has different duration floors (~45s for lyria-4) and no finetunes.
 *
 * Lyria runs on the Gemini key. Unsupported capabilities throw
 * MusicCapabilityUnsupportedError.
 */

export const MUSIC_PROVIDER_IDS = ["elevenlabs", "lyria"] as const;

export type MusicProviderId = (typeof MUSIC_PROVIDER_IDS)[number];

export const MUSIC_PROVIDER_NAMES: Record<MusicProviderId, string> = {
  elevenlabs: "ElevenLabs",
  lyria: "Google Lyria",
};

/** Active when the user has neither picked a provider nor saved a key. */
export const DEFAULT_MUSIC_PROVIDER_ID: MusicProviderId = "elevenlabs";

/** Until the user picks a provider, the first of these with a key is active. */
export const MUSIC_PROVIDER_PREFERENCE: readonly MusicProviderId[] = [
  "lyria",
  "elevenlabs",
];

export type MusicProviderCapability =
  | "promptGenerate"
  | "compositionPlan"
  | "inpaint"
  | "referenceConditioning"
  | "stemSeparation"
  | "addLayer"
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
  finetunes: false,
  progressStreaming: false,
  multiTurnEdit: true,
  duration: {
    minMs: 45_000,
    maxMs: 300_000,
    promptPathMaxMs: 300_000,
  },
};

export const MUSIC_PROVIDER_CAPABILITIES: Record<
  MusicProviderId,
  MusicProviderCapabilities
> = {
  elevenlabs: ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
  lyria: LYRIA_MUSIC_PROVIDER_CAPABILITIES,
};

export const LYRIA_SONG_MODEL_ID = "lyria-4" as const;
/** Lyria returns about this much or more. Composer cuts shorter parts out of it. */
export const LYRIA_SONG_MIN_MS = 45_000;
/** Longest audio Lyria accepts as an upload or returns. */
export const LYRIA_MAX_UPLOAD_MS = 300_000;
/** Shortest audio Lyria accepts as an upload. */
export const LYRIA_MIN_UPLOAD_MS = 3_000;

/** Longest song any provider writes from a prompt. */
export const MAX_PROMPT_MUSIC_LENGTH_MS = Math.max(
  ...Object.values(MUSIC_PROVIDER_CAPABILITIES).map(
    ({ duration }) => duration.promptPathMaxMs,
  ),
);

export interface MusicProviderStatus {
  /** The provider the user picked, or else the preferred one that has a key. */
  activeProviderId: MusicProviderId;
  /** Providers with a saved key. */
  configuredProviderIds: readonly MusicProviderId[];
}

/**
 * The provider for a job: the active one if it can do it, or else another that
 * can and has a key. Null when no key covers the job.
 */
export function musicProviderFor(
  { activeProviderId, configuredProviderIds }: MusicProviderStatus,
  capability: MusicProviderCapability,
): MusicProviderId | null {
  return (
    [activeProviderId, ...configuredProviderIds].find((id) =>
      musicProviderSupports(MUSIC_PROVIDER_CAPABILITIES[id], capability),
    ) ?? null
  );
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
/** The API's list price. A subscription's included minutes come off it. */
const ELEVENLABS_USD_PER_MINUTE = 0.15;

/** What a job costs at list price, or null where the service publishes no price. */
export function musicPrice(
  providerId: MusicProviderId,
  { lengthMs, requests = 1 }: { lengthMs?: number; requests?: number } = {},
): string | null {
  if (providerId === "lyria") {
    return `about $${(LYRIA_USD_PER_REQUEST * requests).toFixed(2)}`;
  }
  if (lengthMs === undefined) return null;
  const usd = (lengthMs / 60_000) * ELEVENLABS_USD_PER_MINUTE;
  return `about $${Math.max(0.01, usd).toFixed(2)}`;
}

/** Says which service did a job, and what it cost where that is known. */
export function madeWith(
  providerId: MusicProviderId,
  job?: Parameters<typeof musicPrice>[1],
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
