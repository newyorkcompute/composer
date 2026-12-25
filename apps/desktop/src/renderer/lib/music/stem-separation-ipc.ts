import {
  isMusicStemSeparationConfirmationRequiredEnvelope,
  musicStemSeparationSuccessSchema,
  type MusicStemSeparationRequestInput,
  type MusicStemSeparationSuccess,
} from "../../../shared/music-stem-separation-schema";
import { invokeTrackedMusicRequest, unwrapMusicIpcResult } from "./music-ipc";

export async function invokeMusicSeparateStems(
  request: MusicStemSeparationRequestInput,
): Promise<
  | MusicStemSeparationSuccess
  | { requiresCostConfirmation: true; message: string }
> {
  const requestId = crypto.randomUUID();
  return invokeTrackedMusicRequest(requestId, async () => {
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
    return musicStemSeparationSuccessSchema.parse(unwrapMusicIpcResult(result));
  });
}
