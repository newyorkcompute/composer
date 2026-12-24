import type { CompositionPlan } from "@composer/song/composition-plan";
import type {
  MusicGenerationRequestInput,
  MusicPlanRequestInput,
} from "../../../shared/music-generation-schema";
import { musicRequestIdSchema } from "../../../shared/music-generation-schema";
import {
  isMusicProviderFailureEnvelope,
  MusicGenerationError,
} from "../../../shared/music-generation-failure";
import {
  isMusicCancelledError,
  MusicCancelledError,
} from "../../../shared/music-errors";
import type { ImportedAudioFile } from "../../../shared/ipc";
import {
  isMusicInpaintConfirmationRequiredEnvelope,
  type MusicInpaintRequestInput,
} from "../../../shared/music-inpaint-schema";
import type { MusicExtendRequest } from "../../../shared/music-extend-schema";
import type {
  MusicLayerRequest,
  MusicLayerResult,
} from "../../../shared/music-layer-schema";
import type {
  MusicListenRequest,
  MusicListenResult,
} from "../../../shared/music-listen-schema";
import {
  isMusicReferenceConditioningConfirmationRequiredEnvelope,
  type MusicReferenceConditioningRequestInput,
  type MusicReferenceUpload,
} from "../../../shared/music-reference-conditioning-schema";
import {
  cancelTrackedMusicRequest,
  isMusicRequestTracked,
  trackMusicRequest,
  untrackMusicRequest,
} from "./music-request-tracker";
import {
  clearMusicProgressOwnership,
  registerMusicProgressOwnership,
  unregisterMusicProgressOwnership,
} from "./music-progress-store";

export {
  isMusicCancelledError,
  MusicCancelledError,
  MusicGenerationError,
};

export type MusicIpcOptions = {
  requestId?: string;
};

function createMusicRequestId(): string {
  return crypto.randomUUID();
}

function resolveMusicRequestId(requestId?: string): string {
  if (requestId !== undefined) {
    return musicRequestIdSchema.parse(requestId);
  }
  return createMusicRequestId();
}

export function cancelMusicRequest(requestId: string): void {
  cancelTrackedMusicRequest(requestId);
}

async function invokeTrackedMusicRequest<T>(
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

export function clearTrackedMusicProgress(): void {
  clearMusicProgressOwnership();
}

function unwrapMusicIpcResult<T>(result: unknown): T {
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

type ClipEditResult =
  ImportedAudioFile | { requiresUploadConfirmation: true; message: string };

export function invokeMusicInpaint(
  request: MusicInpaintRequestInput,
): Promise<ClipEditResult> {
  return invokeClipEdit((requestId) =>
    window.composer.music.inpaint({ ...request, requestId }),
  );
}

export function invokeMusicExtend(
  request: Omit<MusicExtendRequest, "requestId">,
): Promise<ClipEditResult> {
  return invokeClipEdit((requestId) =>
    window.composer.music.extend({ ...request, requestId }),
  );
}

async function invokeClipEdit(
  send: (requestId: string) => Promise<unknown>,
): Promise<ClipEditResult> {
  const requestId = createMusicRequestId();
  return invokeTrackedMusicRequest(requestId, async () => {
    const result = await send(requestId);
    if (isMusicInpaintConfirmationRequiredEnvelope(result)) {
      return {
        requiresUploadConfirmation: true,
        message: result.message,
      };
    }
    return unwrapMusicIpcResult(result);
  });
}

export async function invokeMusicGenerateWithReference(
  request: MusicReferenceConditioningRequestInput,
  prepareUpload?: () => Promise<MusicReferenceUpload | undefined>,
): Promise<
  ImportedAudioFile | { requiresUploadConfirmation: true; message: string }
> {
  const requestId = createMusicRequestId();
  return invokeTrackedMusicRequest(requestId, async () => {
    const upload = await prepareUpload?.();
    // Stop can land while the upload is being prepared, before main knows it.
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
    const result = await window.composer.music.generateWithReference({
      ...request,
      ...(upload ? { upload } : {}),
      requestId,
    });
    if (isMusicReferenceConditioningConfirmationRequiredEnvelope(result)) {
      return {
        requiresUploadConfirmation: true,
        message: result.message,
      };
    }
    return unwrapMusicIpcResult(result);
  });
}

export async function invokeMusicAddLayer<
  Mix extends Pick<MusicLayerRequest, "wav" | "durationMs">,
  Output,
>(
  request: Omit<MusicLayerRequest, "requestId" | "wav" | "durationMs">,
  prepareMix: () => Promise<Mix>,
  place: (
    generated: { mix: Mix; result: MusicLayerResult },
    assertActive: () => void,
  ) => Promise<Output>,
): Promise<Output> {
  const requestId = createMusicRequestId();
  const assertActive = () => {
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
  };
  return invokeTrackedMusicRequest(requestId, async () => {
    const mix = await prepareMix();
    // Stop can land while the mix is being made, before main knows the request.
    assertActive();
    const result = unwrapMusicIpcResult<MusicLayerResult>(
      await window.composer.music.addLayer({
        ...request,
        wav: mix.wav,
        durationMs: mix.durationMs,
        requestId,
      }),
    );
    assertActive();
    return await place({ mix, result }, assertActive);
  });
}

export async function invokeMusicListen(
  request: Omit<MusicListenRequest, "requestId" | "wav">,
  prepareWav: () => Promise<Uint8Array>,
): Promise<MusicListenResult> {
  const requestId = createMusicRequestId();
  return invokeTrackedMusicRequest(requestId, async () => {
    const wav = await prepareWav();
    // Stop can land while the mix is being made, before main knows the request.
    if (!isMusicRequestTracked(requestId)) throw new MusicCancelledError();
    return unwrapMusicIpcResult<MusicListenResult>(
      await window.composer.music.listen({ ...request, wav, requestId }),
    );
  });
}
