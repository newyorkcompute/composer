import type { CompositionPlan } from "@composer/song/composition-plan";
import type { MusicProviderDiagnostics } from "./music-provider-diagnostics";

export const MUSIC_PROVIDER_FAILURE_KIND = "music-provider-failure" as const;

export type MusicProviderFailureDetails = {
  requestId?: string;
  promptSuggestion?: string;
  compositionPlanSuggestion?: CompositionPlan;
  retryAfterMs?: number;
  compositionPlanSuggestionUnusable?: boolean;
};

export type MusicProviderFailureEnvelope = MusicProviderFailureDetails & {
  kind: typeof MUSIC_PROVIDER_FAILURE_KIND;
  message: string;
};

export class MusicGenerationError extends Error {
  readonly requestId?: string;
  readonly promptSuggestion?: string;
  readonly compositionPlanSuggestion?: CompositionPlan;
  readonly retryAfterMs?: number;
  readonly compositionPlanSuggestionUnusable?: boolean;

  constructor(message: string, details?: MusicProviderFailureDetails) {
    super(message);
    this.name = "MusicGenerationError";
    this.requestId = details?.requestId;
    this.promptSuggestion = details?.promptSuggestion;
    this.compositionPlanSuggestion = details?.compositionPlanSuggestion;
    this.retryAfterMs = details?.retryAfterMs;
    this.compositionPlanSuggestionUnusable =
      details?.compositionPlanSuggestionUnusable;
  }

  static fromEnvelope(
    envelope: MusicProviderFailureEnvelope,
  ): MusicGenerationError {
    const { kind: _kind, message, ...details } = envelope;
    return new MusicGenerationError(message, details);
  }
}

export function isMusicGenerationError(
  error: unknown,
): error is MusicGenerationError {
  if (error instanceof MusicGenerationError) {
    return true;
  }
  return error instanceof Error && error.name === "MusicGenerationError";
}

export function isMusicProviderFailureEnvelope(
  value: unknown,
): value is MusicProviderFailureEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicProviderFailureEnvelope).kind === MUSIC_PROVIDER_FAILURE_KIND
  );
}

export function toMusicProviderFailureEnvelope(
  error: MusicGenerationError,
): MusicProviderFailureEnvelope {
  return {
    kind: MUSIC_PROVIDER_FAILURE_KIND,
    message: error.message,
    requestId: error.requestId,
    promptSuggestion: error.promptSuggestion,
    compositionPlanSuggestion: error.compositionPlanSuggestion,
    retryAfterMs: error.retryAfterMs,
    compositionPlanSuggestionUnusable: error.compositionPlanSuggestionUnusable,
  };
}

export function musicProviderFailureDetailsFromDiagnostics(
  diagnostics: MusicProviderDiagnostics,
): MusicProviderFailureDetails {
  return {
    requestId: diagnostics.requestId,
    promptSuggestion: diagnostics.promptSuggestion,
    compositionPlanSuggestion: diagnostics.compositionPlanSuggestion,
    retryAfterMs: diagnostics.retryAfterMs,
    compositionPlanSuggestionUnusable:
      diagnostics.compositionPlanSuggestionUnusable,
  };
}
