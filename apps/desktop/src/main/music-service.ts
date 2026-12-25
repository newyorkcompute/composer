import {
  readElevenLabsBytes,
  requestElevenLabs,
  requireElevenLabsApiKey,
  uploadElevenLabsSong,
  type ElevenLabsComposeDeps,
} from "@composer/ai-music/elevenlabs";
import { extractMusicGenerationResponseMetadata } from "@composer/ai-music/elevenlabs-headers";
import {
  normalizeElevenLabsError,
  throwIfMusicCancelled,
} from "@composer/ai-music/elevenlabs-request";
import {
  extendElevenLabsSong,
  followElevenLabsReference,
  replaceElevenLabsSection,
} from "@composer/ai-music/elevenlabs-song";
import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";
import {
  assertSupportedAudioUpload,
  ImportSignatureError,
} from "@composer/desktop/shared/import-file-signatures";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import type { MusicExtendRequest } from "@composer/desktop/shared/music-extend-schema";
import {
  MAX_GENERATION_CHUNK_MS,
  MUSIC_INPAINT_CONFIRMATION_MESSAGE,
} from "@composer/desktop/shared/music-inpaint-constants";
import {
  createMusicInpaintConfirmationRequiredEnvelope,
  musicInpaintRequestSchema,
  type MusicInpaintConfirmationRequiredEnvelope,
  type MusicInpaintRequest,
} from "@composer/desktop/shared/music-inpaint-schema";
import { MUSIC_REFERENCE_CONDITIONING_UPLOAD_CONFIRMATION_MESSAGE } from "@composer/desktop/shared/music-reference-conditioning-constants";
import {
  createMusicReferenceConditioningConfirmationRequiredEnvelope,
  musicReferenceConditioningRequestSchema,
  type MusicReferenceConditioningConfirmationRequiredEnvelope,
  type MusicReferenceConditioningRequest,
} from "@composer/desktop/shared/music-reference-conditioning-schema";
import {
  calculateStemSeparationTimeoutMs,
  ELEVENLABS_STEM_SEPARATION_URL,
  MAX_STEM_ZIP_COMPRESSED_BYTES,
  MUSIC_STEM_SEPARATION_CONFIRMATION_MESSAGE,
  MUSIC_STEM_SEPARATION_OUTPUT_FORMAT,
} from "@composer/desktop/shared/music-stem-separation-constants";
import {
  createMusicStemSeparationConfirmationRequiredEnvelope,
  musicStemSeparationRequestSchema,
  type MusicStemSeparationConfirmationRequiredEnvelope,
  type MusicStemSeparationRequest,
} from "@composer/desktop/shared/music-stem-separation-schema";

import { normalizeMusicLocalError } from "./music-local-errors";
import {
  extractStemZipEntries,
  MusicStemZipError,
  type ExtractedStemEntry,
} from "./music-stem-zip";
import {
  createMusicUploadCache,
  fingerprint,
  normalizeUploadAssetPath,
  type MusicUploadCache,
} from "./music-upload-cache";

export type MusicServiceDeps = ElevenLabsComposeDeps & {
  readAsset?: (assetPath: string, signal?: AbortSignal) => Promise<Uint8Array>;
};

export type MusicInpaintDeps = MusicServiceDeps & {
  uploadCache?: MusicUploadCache;
};

const defaultMusicUploadCache = createMusicUploadCache();

function pathBasename(assetPath: string): string {
  const parts = assetPath.replaceAll("\\", "/").split("/");
  return parts[parts.length - 1] || "clip.mp3";
}

/** Reads a clip to send, with the type that its contents show. */
async function readSourceAudio(
  assetPath: string,
  { readAsset, signal }: MusicServiceDeps,
  unavailableMessage: string,
): Promise<{ bytes: Uint8Array; mimeType: string; filename: string }> {
  if (!readAsset) {
    throw new MusicGenerationError(unavailableMessage);
  }
  const filename = pathBasename(assetPath);
  try {
    const bytes = await readAsset(assetPath, signal);
    throwIfMusicCancelled(signal);
    return { bytes, filename, ...assertSupportedAudioUpload(bytes, filename) };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new MusicCancelledError();
    }
    if (error instanceof MusicCancelledError) throw error;
    if (error instanceof ImportSignatureError) throw new MusicGenerationError(error.message);
    const localError = normalizeMusicLocalError(error);
    if (localError) throw localError;
    throwIfMusicCancelled(signal);
    throw normalizeElevenLabsError(error);
  }
}

/**
 * Returns the ID of the song in ElevenLabs, uploading the clip if it has none.
 * Returns null when the upload still needs the user's consent.
 */
async function resolveSourceSongId(
  request: Pick<
    MusicInpaintRequest,
    "projectGeneration" | "assetPath" | "providerSongId" | "confirmUploadCost"
  >,
  deps: MusicInpaintDeps,
): Promise<string | null> {
  const apiKey = requireElevenLabsApiKey(deps);
  if (request.providerSongId) {
    return request.providerSongId;
  }
  if (!request.confirmUploadCost) {
    return null;
  }

  const audio = await readSourceAudio(
    request.assetPath,
    deps,
    "Audio upload is unavailable for this music request.",
  );
  const uploadCache = deps.uploadCache ?? defaultMusicUploadCache;
  const cacheKey = {
    accountFingerprint: fingerprint(apiKey),
    projectGeneration: request.projectGeneration,
    assetPath: normalizeUploadAssetPath(request.assetPath),
    contentFingerprint: fingerprint(audio.bytes),
  };
  const cachedSongId = uploadCache.get(cacheKey);
  if (cachedSongId) {
    return cachedSongId;
  }

  const songId = await uploadElevenLabsSong(audio, deps);
  uploadCache.set(cacheKey, songId);
  throwIfMusicCancelled(deps.signal);
  return songId;
}

export type MusicInpaintOutcome =
  | MusicGenerationResult
  | MusicInpaintConfirmationRequiredEnvelope;

function inpaintConfirmation(): MusicInpaintConfirmationRequiredEnvelope {
  return createMusicInpaintConfirmationRequiredEnvelope(MUSIC_INPAINT_CONFIRMATION_MESSAGE);
}

export async function inpaintMusic(
  request: MusicInpaintRequest,
  deps: MusicInpaintDeps = {},
): Promise<MusicInpaintOutcome> {
  const parsed = musicInpaintRequestSchema.parse(request);
  const { startMs, endMs } = parsed.replaceRangeMs;
  if (endMs - startMs > MAX_GENERATION_CHUNK_MS) {
    throw new MusicGenerationError(
      `ElevenLabs can change up to ${MAX_GENERATION_CHUNK_MS / 1000} seconds at a time, and this is ${Math.ceil((endMs - startMs) / 1000)} seconds. Nothing was sent. Choose fewer bars, or make a new take of the whole clip.`,
    );
  }
  const songId = await resolveSourceSongId(parsed, deps);
  if (!songId) return inpaintConfirmation();
  return replaceElevenLabsSection(
    {
      requestId: parsed.requestId,
      songId,
      windowMs: parsed.sourceWindowMs,
      rangeMs: parsed.replaceRangeMs,
      replacement: parsed.replacement,
    },
    { ...deps, maxAudioBytes: MAX_IMPORT_FILE_BYTES },
  );
}

/**
 * The longest clip that can be made longer. The result is saved as 16-bit stereo
 * WAV at 48 kHz, with room for a service that returns a little more than asked.
 */
const MAX_EXTENDED_MS = Math.floor(MAX_IMPORT_FILE_BYTES / (48 * 4)) - 5_000;

export async function extendMusic(
  request: MusicExtendRequest,
  deps: MusicInpaintDeps = {},
): Promise<MusicInpaintOutcome> {
  const { startMs, endMs } = request.sourceWindowMs;
  if (endMs - startMs + request.addedMs > MAX_EXTENDED_MS) {
    throw new MusicGenerationError(
      `The clip and its new part can be up to ${Math.floor(MAX_EXTENDED_MS / 1000)} seconds together, and this would be ${Math.ceil((endMs - startMs + request.addedMs) / 1000)} seconds. Nothing was sent. Split the clip near the new part, then make the shorter piece longer.`,
    );
  }
  const songId = await resolveSourceSongId(request, deps);
  if (!songId) return inpaintConfirmation();
  const { requestId, sourceWindowMs: windowMs, place, atMs, addedMs, prompt, lyrics } = request;
  return extendElevenLabsSong(
    { requestId, songId, windowMs, place, atMs, addedMs, prompt, lyrics },
    { ...deps, maxAudioBytes: MAX_IMPORT_FILE_BYTES },
  );
}

export type MusicReferenceConditioningOutcome =
  | MusicGenerationResult
  | MusicReferenceConditioningConfirmationRequiredEnvelope;

export async function generateMusicWithReference(
  request: MusicReferenceConditioningRequest,
  deps: MusicInpaintDeps = {},
): Promise<MusicReferenceConditioningOutcome> {
  const parsed = musicReferenceConditioningRequestSchema.parse(request);
  const songId = await resolveSourceSongId(parsed, deps);
  if (!songId) {
    return createMusicReferenceConditioningConfirmationRequiredEnvelope(
      MUSIC_REFERENCE_CONDITIONING_UPLOAD_CONFIRMATION_MESSAGE,
    );
  }
  return followElevenLabsReference(
    {
      requestId: parsed.requestId,
      songId,
      rangeMs: parsed.referenceRangeMs,
      musicLengthMs: parsed.outputDurationMs,
      part: parsed.generation,
      strength: parsed.conditionStrength,
      forceInstrumental: parsed.forceInstrumental,
    },
    { ...deps, maxAudioBytes: MAX_IMPORT_FILE_BYTES },
  );
}

export interface MusicStemSeparationResult {
  stems: ExtractedStemEntry[];
  metadata: MusicGenerationSuccessMetadata;
}

export type MusicStemSeparationOutcome =
  | MusicStemSeparationResult
  | MusicStemSeparationConfirmationRequiredEnvelope;

export async function separateMusicStems(
  request: MusicStemSeparationRequest,
  deps: MusicServiceDeps = {},
): Promise<MusicStemSeparationOutcome> {
  const parsed = musicStemSeparationRequestSchema.parse(request);
  requireElevenLabsApiKey(deps);
  if (!parsed.confirmCost) {
    return createMusicStemSeparationConfirmationRequiredEnvelope(
      MUSIC_STEM_SEPARATION_CONFIRMATION_MESSAGE,
    );
  }

  const { bytes, mimeType, filename } = await readSourceAudio(
    parsed.assetPath,
    deps,
    "Stem separation is unavailable for this request.",
  );
  const body = new FormData();
  body.append("file", new Blob([Buffer.from(bytes)], { type: mimeType }), filename);
  body.append("stem_variation_id", parsed.vocalsOnly ? "two_stems_v1" : "six_stems_v1");

  return requestElevenLabs(
    `${ELEVENLABS_STEM_SEPARATION_URL}?output_format=${MUSIC_STEM_SEPARATION_OUTPUT_FORMAT}`,
    { body },
    { mode: "compose", timeoutMs: calculateStemSeparationTimeoutMs(bytes.byteLength) },
    deps,
    async (response, signal) => {
      const zipBytes = await readElevenLabsBytes(response, {
        maxBytes: MAX_STEM_ZIP_COMPRESSED_BYTES,
        signal,
        externalSignal: deps.signal,
      });
      try {
        const stems = await extractStemZipEntries(zipBytes, { signal: deps.signal });
        throwIfMusicCancelled(deps.signal);
        return {
          stems,
          metadata: {
            clientRequestId: parsed.requestId,
            generationMode: "stemSeparation",
            ...extractMusicGenerationResponseMetadata(response.headers),
          },
        };
      } catch (error) {
        if (error instanceof MusicStemZipError) throw new MusicGenerationError(error.message);
        throw error;
      }
    },
  );
}
