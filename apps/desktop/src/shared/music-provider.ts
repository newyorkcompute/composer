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
      promptPathMaxMs: 30_000,
    },
  };

/**
 * Lyria Interactions API (`lyria-4` / `lyria-3-clip-preview`).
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
    // Up to 30s uses lyria-3-clip-preview. Longer uses lyria-4 (~45s–5min).
    minMs: 30_000,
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

export const LYRIA_CLIP_MODEL_ID = "lyria-3-clip-preview" as const;
export const LYRIA_SONG_MODEL_ID = "lyria-4" as const;
export const LYRIA_CLIP_MAX_MS = 30_000;
export const LYRIA_SONG_MIN_MS = 45_000;
/** Longest audio Lyria accepts as an upload or returns. */
export const LYRIA_MAX_UPLOAD_MS = 300_000;
/** Shortest audio Lyria accepts as an upload. */
export const LYRIA_MIN_UPLOAD_MS = 3_000;

export function musicProviderSupports(
  capabilities: MusicProviderCapabilities,
  capability: MusicProviderCapability,
): boolean {
  return capabilities[capability] === true;
}
