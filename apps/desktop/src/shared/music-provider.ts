/**
 * Music audio provider identity and capability flags.
 *
 * Composer’s DAW loop (preview/apply, clips, progress) is provider-agnostic.
 * Concrete backends differ: ElevenLabs uses composition plans + song IDs;
 * Google Lyria 4 uses Interactions API turns (`previous_interaction_id`) and
 * has different duration floors (~45s for lyria-4) and no finetunes.
 *
 * First PR: ElevenLabs only. Lyria plugs in as a second MusicAudioProvider
 * with its own credentials and unsupported capabilities throwing
 * MusicCapabilityUnsupportedError.
 */

export const MUSIC_PROVIDER_IDS = ["elevenlabs", "lyria"] as const;

export type MusicProviderId = (typeof MUSIC_PROVIDER_IDS)[number];

export const DEFAULT_MUSIC_PROVIDER_ID: MusicProviderId = "elevenlabs";

export type MusicProviderCapability =
  | "promptGenerate"
  | "compositionPlan"
  | "inpaint"
  | "referenceConditioning"
  | "stemSeparation"
  | "finetunes"
  | "progressStreaming"
  | "multiTurnEdit";

export interface MusicProviderDurationLimits {
  /** Inclusive minimum generation length in milliseconds. */
  minMs: number;
  /** Inclusive maximum generation length in milliseconds. */
  maxMs: number;
  /**
   * Soft UI/prompt-path cap used by Composer for short layers.
   * Providers may allow longer on plan or multi-turn paths.
   */
  promptPathMaxMs?: number;
}

export interface MusicProviderCapabilities {
  promptGenerate: boolean;
  compositionPlan: boolean;
  inpaint: boolean;
  referenceConditioning: boolean;
  stemSeparation: boolean;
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

/** ElevenLabs Music v2.5 — current Composer default. */
export const ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES: MusicProviderCapabilities =
  {
    promptGenerate: true,
    compositionPlan: true,
    inpaint: true,
    referenceConditioning: true,
    stemSeparation: true,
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
 * Documented Lyria 4 shape for the next adapter (not wired yet).
 * @see https://aistudio.google.com/docs/music-generation
 */
export const LYRIA_MUSIC_PROVIDER_CAPABILITIES: MusicProviderCapabilities = {
  promptGenerate: true,
  compositionPlan: false,
  inpaint: true,
  referenceConditioning: true,
  stemSeparation: false,
  finetunes: false,
  progressStreaming: false,
  multiTurnEdit: true,
  duration: {
    // lyria-4 full songs are roughly 45s–5min; short clips use lyria-3-clip-preview.
    minMs: 45_000,
    maxMs: 300_000,
  },
};

export function musicProviderSupports(
  capabilities: MusicProviderCapabilities,
  capability: MusicProviderCapability,
): boolean {
  return capabilities[capability] === true;
}
