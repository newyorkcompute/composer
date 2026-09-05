import { ipcMain } from "electron";

import {
  isMusicGenerationError,
  toMusicProviderFailureEnvelope,
  type MusicProviderFailureEnvelope,
} from "@composer/desktop/shared/music-generation-failure";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import {
  isMusicInpaintConfirmationRequiredEnvelope,
  musicInpaintRequestSchema,
} from "@composer/desktop/shared/music-inpaint-schema";
import type { ImportedAudioFile } from "../../shared/ipc";
import { parseMusicGenerationSuccessMetadata } from "@composer/desktop/shared/music-generation-provenance";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  musicRequestIdSchema,
} from "../../shared/music-generation-schema";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import { MusicRequestRegistry } from "../music-request-registry";
import {
  draftCompositionPlan,
  generateMusicDetailed,
  inpaintMusic,
  MusicNotConfiguredError,
} from "../music-service";
import type { ProjectService } from "../project-service";
import type { TrustedWindow } from "./trusted-window";

const defaultMusicRequestRegistry = new MusicRequestRegistry();

function parseMusicCancelRequestId(requestId: unknown): string {
  return musicRequestIdSchema.parse(requestId);
}

async function discardImportedAudioIfCancelled(
  service: ProjectService,
  signal: AbortSignal,
  imported: ImportedAudioFile,
  projectGeneration: number,
): Promise<ImportedAudioFile> {
  if (!signal.aborted) {
    return imported;
  }
  try {
    await service.deleteStagedAsset(imported.assetPath, projectGeneration);
  } catch {
    // Best-effort cleanup: cancellation stays authoritative even when delete fails.
  }
  throw new MusicCancelledError();
}

function toMusicIpcResult<T>(
  error: unknown,
): T | MusicProviderFailureEnvelope {
  if (isMusicGenerationError(error)) {
    return toMusicProviderFailureEnvelope(error);
  }
  throw error;
}

export function registerMusicIpcHandlers(
  trustedWindow: TrustedWindow,
  service: ProjectService,
  settings: ElevenLabsSettingsService,
  registry: MusicRequestRegistry = defaultMusicRequestRegistry,
): void {
  ipcMain.handle(IPC_CHANNELS.musicGenerate, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicGenerationRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      const apiKey = await settings.resolveApiKey();
      const generation = await generateMusicDetailed(request, {
        env: { ELEVENLABS_API_KEY: apiKey },
        signal,
      });
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      const imported = await service.importAudioFromBytes(
        `eleven-music-${Date.now()}.mp3`,
        generation.audio,
        request.projectGeneration,
      );
      return discardImportedAudioIfCancelled(
        service,
        signal,
        {
          ...imported,
          generationSuccess: parseMusicGenerationSuccessMetadata(
            generation.metadata,
          ),
        },
        request.projectGeneration,
      );
    } catch (error) {
      if (error instanceof MusicCancelledError) {
        throw error;
      }
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      return toMusicIpcResult<ImportedAudioFile>(error);
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicInpaint, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicInpaintRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      const apiKey = await settings.resolveApiKey();
      const outcome = await inpaintMusic(request, {
        env: { ELEVENLABS_API_KEY: apiKey },
        signal,
        readAsset: (assetPath, readSignal) =>
          service.readProjectAssetBytes(
            assetPath,
            request.projectGeneration,
            readSignal,
          ),
      });
      if (isMusicInpaintConfirmationRequiredEnvelope(outcome)) {
        return outcome;
      }
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      const imported = await service.importAudioFromBytes(
        `eleven-inpaint-${Date.now()}.mp3`,
        outcome.audio,
        request.projectGeneration,
      );
      return discardImportedAudioIfCancelled(
        service,
        signal,
        {
          ...imported,
          generationSuccess: parseMusicGenerationSuccessMetadata(
            outcome.metadata,
          ),
        },
        request.projectGeneration,
      );
    } catch (error) {
      if (error instanceof MusicCancelledError) {
        throw error;
      }
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      return toMusicIpcResult<ImportedAudioFile>(error);
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicPlan, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicPlanRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      const apiKey = await settings.resolveApiKey();
      const plan = await draftCompositionPlan(request, {
        env: { ELEVENLABS_API_KEY: apiKey },
        signal,
      });
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      return plan;
    } catch (error) {
      if (error instanceof MusicCancelledError) {
        throw error;
      }
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      return toMusicIpcResult<Awaited<ReturnType<typeof draftCompositionPlan>>>(
        error,
      );
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicCancel, async (event, requestId: unknown) => {
    trustedWindow(event);
    registry.cancel(parseMusicCancelRequestId(requestId));
  });
}
