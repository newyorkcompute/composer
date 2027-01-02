import type { CompositionPlan } from "@composer/song/composition-plan";
import type {
  MusicGenerationRequestInput,
  MusicPlanRequestInput,
} from "@composer/ai-music/music-generation-schema";
import { musicRequestIdSchema } from "@composer/ai-music/music-generation-schema";
import {
  isMusicCancelledError,
  isMusicProviderFailureEnvelope,
  MusicCancelledError,
  MusicGenerationError,
} from "@composer/ai-music/errors";
import type { MusicProviderId } from "@composer/ai-music/music-provider";
import { MAX_MUSIC_UPLOAD_BYTES } from "@composer/cloud/music-contract";
import type { ImportedAudioFile } from "../../../shared/ipc";
import type { MusicInpaintRequestInput } from "../../../shared/music-inpaint-schema";
import type { MusicExtendRequest } from "../../../shared/music-extend-schema";
import type {
  MusicLayerRequest,
  MusicLayerResult,
} from "@composer/ai-music/music-layer-schema";
import type {
  MusicListenRequest,
  MusicListenResult,
} from "../../../shared/music-listen-schema";
import type {
  MusicReferenceConditioningRequestInput,
  MusicReferenceUpload,
} from "../../../shared/music-reference-conditioning-schema";
import {
  isMusicRequestTracked,
  trackMusicRequest,
  untrackMusicRequest,
} from "./music-request-tracker";
import {
  registerMusicProgressOwnership,
  unregisterMusicProgressOwnership,
} from "./music-progress-store";

export {
  isMusicCancelledError,
  MusicCancelledError,
};

export type MusicIpcOptions = {
  requestId?: string;
};

function resolveMusicRequestId(requestId?: string): string {
  if (requestId !== undefined) {
    return musicRequestIdSchema.parse(requestId);
  }
  return crypto.randomUUID();
}

export async function invokeTrackedMusicRequest<T>(
  requestId: string,
  invoke: () => Promise<T>,
  options?: { trackProgress?: boolean },
): Promise<T> {
  trackMusicRequest(requestId);
  if (options?.trackProgress) {
    registerMusicProgressOwnership(requestId);
  }
  try {
    return await invoke();
  } catch (error) {
    if (isMusicCancelledError(error)) {
      throw new MusicCancelledError();
    }
    throw error;
  } finally {
    if (options?.trackProgress) {
      unregisterMusicProgressOwnership(requestId);
    }
    untrackMusicRequest(requestId);
  }
}

export function unwrapMusicIpcResult<T>(result: unknown): T {
  if (isMusicProviderFailureEnvelope(result)) {
    throw MusicGenerationError.fromEnvelope(result);
  }
  return result as T;
}

export async function invokeMusicGenerate(
  request: MusicGenerationRequestInput,
  options?: MusicIpcOptions,
): Promise<ImportedAudioFile> {
  const requestId = resolveMusicRequestId(options?.requestId);
  return invokeTrackedMusicRequest(
    requestId,
    async () => {
      const result = await window.composer.music.generate({
        ...request,
        requestId,
      });
      return unwrapMusicIpcResult(result);
    },
    { trackProgress: true },
  );
}

export async function invokeMusicPlan(
  request: MusicPlanRequestInput,
  options?: MusicIpcOptions,
): Promise<CompositionPlan> {
  const requestId = resolveMusicRequestId(options?.requestId);
  return invokeTrackedMusicRequest(requestId, async () => {
    const result = await window.composer.music.plan({ ...request, requestId });
    return unwrapMusicIpcResult(result);
  });
}

export function invokeMusicInpaint(
  request: MusicInpaintRequestInput,
): Promise<ImportedAudioFile> {
  return invokeClipEdit((requestId) =>
    window.composer.music.inpaint({ ...request, requestId }),
  );
}

export function invokeMusicExtend(
  request: Omit<MusicExtendRequest, "requestId">,
): Promise<ImportedAudioFile> {
  return invokeClipEdit((requestId) =>
    window.composer.music.extend({ ...request, requestId }),
  );
}

async function invokeClipEdit(
  send: (requestId: string) => Promise<unknown>,
): Promise<ImportedAudioFile> {
  const requestId = crypto.randomUUID();
  return invokeTrackedMusicRequest(requestId, async () => {
    const result = await send(requestId);
    return unwrapMusicIpcResult(result);
  });
}

export async function invokeMusicGenerateWithReference(
  request: MusicReferenceConditioningRequestInput,
  prepareUpload: () => Promise<MusicReferenceUpload | undefined>,
): Promise<ImportedAudioFile> {
  const requestId = crypto.randomUUID();
  return invokeTrackedMusicRequest(requestId, async () => {
    const upload = await prepareUpload();
    // Stop can land while the upload is being prepared, before main knows it.
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
    const result = await window.composer.music.generateWithReference({
      ...request,
      ...(upload ? { upload } : {}),
      requestId,
    });
    return unwrapMusicIpcResult(result);
  });
}

/** Below Mureka's limit of 10 MB for the longest mix, and in time to the sample. */
const MUREKA_UPLOAD_BITRATE = 192_000;

/**
 * The mix as it is sent. With Composer credits it goes through our server, which takes less than two minutes
 * of WAV, although Lyria hears five.
 */
async function encodeMix(wav: Uint8Array, providerId: MusicProviderId): Promise<Uint8Array> {
  const isForMureka = providerId === "mureka";
  if (!isForMureka && wav.byteLength <= MAX_MUSIC_UPLOAD_BYTES) return wav;
  const { encodeSong } = await import("@/lib/audio/encode-song");
  return encodeSong(wav, "m4a", {
    title: "Mix",
    ...(isForMureka && { bitrate: MUREKA_UPLOAD_BITRATE }),
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });
}

export async function invokeMusicAddLayer<
  Mix extends { wav: Uint8Array; durationMs: number },
  Output,
>(
  request: Omit<MusicLayerRequest, "requestId" | "mix" | "durationMs">,
  prepareMix: () => Promise<Mix>,
  place: (
    generated: { mix: Mix; result: MusicLayerResult },
    assertActive: () => void,
  ) => Promise<Output>,
): Promise<Output> {
  const requestId = crypto.randomUUID();
  const assertActive = () => {
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
  };
  return invokeTrackedMusicRequest(requestId, async () => {
    const mix = await prepareMix();
    const upload = await encodeMix(mix.wav, request.providerId);
    // Stop can land while the mix is being made, before main knows the request.
    assertActive();
    const reply = await window.composer.music.addLayer({
      ...request,
      mix: upload,
      durationMs: mix.durationMs,
      requestId,
    });
    // Before a failure is read, because another service may be asked after one.
    assertActive();
    const result = unwrapMusicIpcResult<MusicLayerResult>(reply);
    return await place({ mix, result }, assertActive);
  });
}

export async function invokeMusicListen(
  request: Omit<MusicListenRequest, "requestId" | "wav">,
  prepareWav: () => Promise<Uint8Array>,
): Promise<MusicListenResult> {
  const requestId = crypto.randomUUID();
  return invokeTrackedMusicRequest(requestId, async () => {
    const wav = await prepareWav();
    // Stop can land while the mix is being made, before main knows the request.
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
    return unwrapMusicIpcResult<MusicListenResult>(
      await window.composer.music.listen({ ...request, wav, requestId }),
    );
  });
}
