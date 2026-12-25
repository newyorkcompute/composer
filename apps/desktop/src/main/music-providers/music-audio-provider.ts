import type { MusicGenerationResult } from "@composer/ai-music/result";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type {
  MusicGenerationRequest,
  MusicPlanRequest,
} from "@composer/desktop/shared/music-generation-schema";
import type { MusicExtendRequest } from "@composer/desktop/shared/music-extend-schema";
import type { MusicInpaintRequest } from "@composer/desktop/shared/music-inpaint-schema";
import type {
  MusicLayerRequest,
  MusicLayerResult,
} from "@composer/desktop/shared/music-layer-schema";
import type { MusicProgressPhase } from "@composer/desktop/shared/music-progress-schema";
import {
  missingMusicProviderMessage,
  type MusicProviderCapabilities,
  type MusicProviderCapability,
  type MusicProviderId,
} from "@composer/desktop/shared/music-provider";
import type { MusicReferenceConditioningRequest } from "@composer/desktop/shared/music-reference-conditioning-schema";
import type { MusicStemSeparationRequest } from "@composer/desktop/shared/music-stem-separation-schema";

import type {
  MusicInpaintOutcome,
  MusicReferenceConditioningOutcome,
  MusicStemSeparationOutcome,
} from "../music-service";

export class MusicCapabilityUnsupportedError extends Error {
  readonly providerId: MusicProviderId;
  readonly capability: MusicProviderCapability;

  constructor(providerId: MusicProviderId, capability: MusicProviderCapability) {
    super(missingMusicProviderMessage(capability));
    this.name = "MusicCapabilityUnsupportedError";
    this.providerId = providerId;
    this.capability = capability;
  }
}

export type MusicProviderSession = {
  signal: AbortSignal;
  onProgress?: (
    phase: MusicProgressPhase,
    metrics?: {
      audioChunkCount?: number;
      decodedAudioBytes?: number;
    },
  ) => void;
  readAsset?: (
    assetPath: string,
    signal?: AbortSignal,
  ) => Promise<Uint8Array>;
};

/**
 * Main-process music backend. IPC and the renderer talk through this surface;
 * ElevenLabs and (later) Lyria implement it with provider-specific HTTP.
 */
export interface MusicAudioProvider {
  readonly id: MusicProviderId;
  readonly capabilities: MusicProviderCapabilities;

  generate(
    request: MusicGenerationRequest,
    session: MusicProviderSession,
  ): Promise<MusicGenerationResult>;

  inpaint(
    request: MusicInpaintRequest,
    session: MusicProviderSession,
  ): Promise<MusicInpaintOutcome>;

  /** Returns the clip's audio with a new part before, inside or after it. */
  extend(
    request: MusicExtendRequest,
    session: MusicProviderSession,
  ): Promise<MusicInpaintOutcome>;

  generateWithReference(
    request: MusicReferenceConditioningRequest,
    session: MusicProviderSession,
  ): Promise<MusicReferenceConditioningOutcome>;

  /** Writes one new part that fits a mix, and returns it on its own. */
  addLayer(
    request: MusicLayerRequest,
    session: MusicProviderSession,
  ): Promise<MusicLayerResult>;

  separateStems(
    request: MusicStemSeparationRequest,
    session: MusicProviderSession,
  ): Promise<MusicStemSeparationOutcome>;

  draftPlan(
    request: MusicPlanRequest,
    session: MusicProviderSession,
  ): Promise<CompositionPlan>;
}
