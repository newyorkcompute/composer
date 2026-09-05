import type {
  CompositionPlan,
  MusicGenerationRequestInput,
  MusicPlanRequestInput,
} from "../../../shared/music-generation-schema";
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
  trackMusicRequest,
  untrackMusicRequest,
} from "./music-request-tracker";

export {
  isMusicCancelledError,
  MusicCancelledError,
  MusicGenerationError,
};

function createMusicRequestId(): string {
  return crypto.randomUUID();
}

async function invokeTrackedMusicRequest<T>(
  requestId: string,
  invoke: () => Promise<T>,
): Promise<T> {
  trackMusicRequest(requestId);
  try {
    return await invoke();
  } catch (error) {
    if (isMusicCancelledError(error)) {
      throw new MusicCancelledError();
    }
    throw error;
  } finally {
    untrackMusicRequest(requestId);
  }
}

function unwrapMusicIpcResult<T>(result: unknown): T {
  if (isMusicProviderFailureEnvelope(result)) {
    throw MusicGenerationError.fromEnvelope(result);
  }
  return result as T;
}

export async function invokeMusicGenerate(
  request: MusicGenerationRequestInput,
): Promise<ImportedAudioFile> {
  const requestId = createMusicRequestId();
  return invokeTrackedMusicRequest(requestId, async () => {
    const result = await window.composer.music.generate({
      ...request,
      requestId,
    });
    return unwrapMusicIpcResult(result);
  });
}

export async function invokeMusicPlan(
  request: MusicPlanRequestInput,
): Promise<CompositionPlan> {
  const requestId = createMusicRequestId();
  return invokeTrackedMusicRequest(requestId, async () => {
    const result = await window.composer.music.plan({ ...request, requestId });
    return unwrapMusicIpcResult(result);
  });
}
