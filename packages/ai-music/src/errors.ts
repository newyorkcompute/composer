import type { CompositionPlan } from "@composer/song/composition-plan";

export const MUSIC_PROVIDER_FAILURE_KIND = "music-provider-failure" as const;

export type MusicProviderFailureDetails = {
  requestId?: string;
  promptSuggestion?: string;
  compositionPlanSuggestion?: CompositionPlan;
  retryAfterMs?: number;
  compositionPlanSuggestionUnusable?: boolean;
  /** Only the account page can help, such as when the credits are used up. */
  needsAccountPage?: boolean;
  /** The service won't make this, such as after a copyright block. Another one still might. */
  refused?: boolean;
  /** The service's own word or number for the failure, such as `recitation`. For our logs, not for people. */
  code?: string;
  /** The service charged for it, or may have, so nothing else should be paid for without asking. */
  mayBeCharged?: boolean;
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
  readonly needsAccountPage?: boolean;
  readonly refused?: boolean;
  readonly code?: string;
  readonly mayBeCharged?: boolean;

  constructor(message: string, details?: MusicProviderFailureDetails) {
    super(message);
    this.name = "MusicGenerationError";
    this.requestId = details?.requestId;
    this.promptSuggestion = details?.promptSuggestion;
    this.compositionPlanSuggestion = details?.compositionPlanSuggestion;
    this.retryAfterMs = details?.retryAfterMs;
    this.compositionPlanSuggestionUnusable =
      details?.compositionPlanSuggestionUnusable;
    this.needsAccountPage = details?.needsAccountPage;
    this.refused = details?.refused;
    this.code = details?.code;
    this.mayBeCharged = details?.mayBeCharged;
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
    needsAccountPage: error.needsAccountPage,
    refused: error.refused,
    code: error.code,
    mayBeCharged: error.mayBeCharged,
  };
}

export class MusicCancelledError extends Error {
  constructor(message = "Music generation was cancelled.") {
    super(message);
    this.name = "MusicCancelledError";
  }
}

export function isMusicCancelledError(error: unknown): boolean {
  if (error instanceof MusicCancelledError) {
    return true;
  }
  if (error instanceof Error) {
    if (error.name === "MusicCancelledError") {
      return true;
    }
    return error.message.includes("Music generation was cancelled");
  }
  return false;
}

/** The service has no API key. */
export class MusicNotConfiguredError extends Error {
  constructor(message = "ELEVENLABS_API_KEY is not configured") {
    super(message);
    this.name = "MusicNotConfiguredError";
  }
}
