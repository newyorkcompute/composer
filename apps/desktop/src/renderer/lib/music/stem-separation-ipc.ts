import type { ImportedStemFile, MusicStemSeparationSuccess } from "../../../shared/music-stem-separation-schema";
import {
  isMusicProviderFailureEnvelope,
  MusicGenerationError,
} from "../../../shared/music-generation-failure";
import {
  isMusicCancelledError,
  MusicCancelledError,
} from "../../../shared/music-errors";
import {
  isMusicStemSeparationConfirmationRequiredEnvelope,
  musicStemSeparationSuccessSchema,
  type MusicStemSeparationRequestInput,
} from "../../../shared/music-stem-separation-schema";
import {
  trackMusicRequest,
  untrackMusicRequest,
} from "./music-request-tracker";

export async function invokeMusicSeparateStems(
  request: MusicStemSeparationRequestInput,
): Promise<
  | MusicStemSeparationSuccess
  | { requiresCostConfirmation: true; message: string }
> {
  const requestId = crypto.randomUUID();
  trackMusicRequest(requestId);
  try {
    const result = await window.composer.music.separateStems({
      ...request,
      requestId,
    });
    if (isMusicStemSeparationConfirmationRequiredEnvelope(result)) {
      return {
        requiresCostConfirmation: true,
        message: result.message,
      };
    }
    if (isMusicProviderFailureEnvelope(result)) {
      throw MusicGenerationError.fromEnvelope(result);
    }
    return musicStemSeparationSuccessSchema.parse(result);
  } catch (error) {
    if (isMusicCancelledError(error)) {
      throw new MusicCancelledError();
    }
    throw error;
  } finally {
    untrackMusicRequest(requestId);
  }
}

export type { ImportedStemFile, MusicStemSeparationSuccess };
