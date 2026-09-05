import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import {
  createMusicInpaintConfirmationRequiredEnvelope,
  type MusicInpaintConfirmationRequiredEnvelope,
} from "@composer/desktop/shared/music-inpaint-schema";
import {
  createMusicReferenceConditioningConfirmationRequiredEnvelope,
  type MusicReferenceConditioningConfirmationRequiredEnvelope,
} from "@composer/desktop/shared/music-reference-conditioning-schema";
import { MUSIC_INPAINT_CONFIRMATION_MESSAGE } from "@composer/desktop/shared/music-inpaint-constants";
import { MUSIC_REFERENCE_CONDITIONING_UPLOAD_CONFIRMATION_MESSAGE } from "@composer/desktop/shared/music-reference-conditioning-constants";
import {
  fingerprintAudioBytes,
  normalizeUploadAssetPath,
  type MusicUploadCache,
} from "./music-upload-cache";
import type { MusicServiceDeps } from "./music-service";

export type MusicSourceSongConfirmationEnvelope =
  | MusicInpaintConfirmationRequiredEnvelope
  | MusicReferenceConditioningConfirmationRequiredEnvelope;

export type MusicSourceSongResolutionRequest = {
  projectGeneration: number;
  assetPath: string;
  providerSongId?: string;
  confirmUploadCost: boolean;
  purpose: "inpaint" | "referenceConditioning";
};

export type MusicSourceSongResolutionResult = {
  songId: string;
  sourceProviderSongId?: string;
};

export type MusicSourceSongResolutionDeps = MusicServiceDeps & {
  readAsset?: (assetPath: string, signal?: AbortSignal) => Promise<Uint8Array>;
  uploadCache?: MusicUploadCache;
  uploadMusicAsset: (
    audio: Uint8Array,
    filename: string,
    apiKey: string,
    deps: MusicServiceDeps,
  ) => Promise<string>;
  pathBasename: (assetPath: string) => string;
  rethrowMusicServiceError: (
    error: unknown,
    signal: AbortSignal | undefined,
    apiKey: string,
  ) => void;
  throwIfMusicCancelled: (signal: AbortSignal | undefined) => void;
};

export type MusicSourceSongResolutionOutcome =
  | MusicSourceSongResolutionResult
  | MusicSourceSongConfirmationEnvelope;

function confirmationEnvelopeForPurpose(
  purpose: MusicSourceSongResolutionRequest["purpose"],
): MusicSourceSongConfirmationEnvelope {
  if (purpose === "referenceConditioning") {
    return createMusicReferenceConditioningConfirmationRequiredEnvelope(
      MUSIC_REFERENCE_CONDITIONING_UPLOAD_CONFIRMATION_MESSAGE,
    );
  }
  return createMusicInpaintConfirmationRequiredEnvelope(
    MUSIC_INPAINT_CONFIRMATION_MESSAGE,
  );
}

export async function resolveMusicSourceSongId(
  request: MusicSourceSongResolutionRequest,
  apiKey: string,
  deps: MusicSourceSongResolutionDeps,
): Promise<MusicSourceSongResolutionOutcome> {
  let sourceSongId = request.providerSongId;
  let sourceProviderSongId = request.providerSongId;

  if (sourceSongId) {
    return { songId: sourceSongId, sourceProviderSongId };
  }

  if (!request.confirmUploadCost) {
    return confirmationEnvelopeForPurpose(request.purpose);
  }
  if (!deps.readAsset) {
    throw new MusicGenerationError(
      "Audio upload is unavailable for this music request.",
    );
  }

  const filename = deps.pathBasename(request.assetPath);
  let audio: Uint8Array;
  try {
    audio = await deps.readAsset(request.assetPath, deps.signal);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new MusicCancelledError();
    }
    deps.rethrowMusicServiceError(error, deps.signal, apiKey);
    throw new MusicGenerationError("Audio upload failed.");
  }
  deps.throwIfMusicCancelled(deps.signal);

  const uploadCache = deps.uploadCache;
  if (!uploadCache) {
    throw new MusicGenerationError("Upload cache is unavailable.");
  }

  const cacheKey = {
    projectGeneration: request.projectGeneration,
    assetPath: normalizeUploadAssetPath(request.assetPath),
    contentFingerprint: fingerprintAudioBytes(audio),
  };
  const cachedSongId = uploadCache.get(cacheKey);
  if (cachedSongId) {
    return { songId: cachedSongId, sourceProviderSongId: cachedSongId };
  }

  sourceSongId = await deps.uploadMusicAsset(audio, filename, apiKey, deps);
  uploadCache.set(cacheKey, sourceSongId);
  sourceProviderSongId = sourceSongId;
  deps.throwIfMusicCancelled(deps.signal);

  return { songId: sourceSongId, sourceProviderSongId };
}
