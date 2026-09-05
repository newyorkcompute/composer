import { ipcMain } from "electron";

import {
  isMusicGenerationError,
  MusicGenerationError,
  toMusicProviderFailureEnvelope,
  type MusicProviderFailureEnvelope,
} from "@composer/desktop/shared/music-generation-failure";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import {
  isMusicInpaintConfirmationRequiredEnvelope,
  musicInpaintRequestSchema,
} from "@composer/desktop/shared/music-inpaint-schema";
import {
  isMusicReferenceConditioningConfirmationRequiredEnvelope,
  musicReferenceConditioningRequestSchema,
} from "@composer/desktop/shared/music-reference-conditioning-schema";
import {
  isMusicStemSeparationConfirmationRequiredEnvelope,
  musicStemSeparationRequestSchema,
  type MusicStemSeparationSuccess,
} from "@composer/desktop/shared/music-stem-separation-schema";
import type { ImportedAudioFile } from "../../shared/ipc";
import { parseMusicGenerationSuccessMetadata } from "@composer/desktop/shared/music-generation-provenance";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  musicRequestIdSchema,
} from "../../shared/music-generation-schema";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import { createMusicProgressEmitter } from "../music-progress-emitter";
import { MusicRequestRegistry } from "../music-request-registry";
import {
  draftCompositionPlan,
  generateMusicWithDetailedStream,
  generateMusicWithReference,
  inpaintMusic,
  separateMusicStems,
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

async function importStemSeparationStems(
  service: ProjectService,
  request: {
    projectGeneration: number;
    requestId: string;
  },
  outcome: Extract<
    Awaited<ReturnType<typeof separateMusicStems>>,
    { stems: unknown }
  >,
  signal: AbortSignal,
): Promise<MusicStemSeparationSuccess> {
  const importedStems: ImportedAudioFile[] = [];
  try {
    for (const stem of outcome.stems) {
      if (signal.aborted) {
        await cleanupImportedStems(service, importedStems, request.projectGeneration);
        throw new MusicCancelledError();
      }
      const imported = await service.importAudioFromBytes(
        stem.importName,
        stem.bytes,
        request.projectGeneration,
      );
      importedStems.push(imported);
      if (signal.aborted) {
        await cleanupImportedStems(service, importedStems, request.projectGeneration);
        throw new MusicCancelledError();
      }
    }

    if (signal.aborted) {
      await cleanupImportedStems(service, importedStems, request.projectGeneration);
      throw new MusicCancelledError();
    }

    return {
      stems: importedStems.map((imported, index) => ({
        name: imported.name,
        assetPath: imported.assetPath,
        url: imported.url,
        stemLabel: outcome.stems[index]?.stemLabel ?? imported.name,
      })),
      clientRequestId: request.requestId,
      ...(outcome.metadata.providerRequestId
        ? { providerRequestId: outcome.metadata.providerRequestId }
        : {}),
    };
  } catch (error) {
    await cleanupImportedStems(service, importedStems, request.projectGeneration);
    throw error;
  }
}

async function cleanupImportedStems(
  service: ProjectService,
  importedStems: readonly ImportedAudioFile[],
  projectGeneration: number,
): Promise<void> {
  await Promise.all(
    importedStems.map(async (stem) => {
      try {
        await service.deleteStagedAsset(stem.assetPath, projectGeneration);
      } catch {
        // Best-effort cleanup.
      }
    }),
  );
}

function toMusicIpcResult<T>(
  error: unknown,
): T | MusicProviderFailureEnvelope {
  if (isMusicGenerationError(error)) {
    return toMusicProviderFailureEnvelope(error);
  }
  throw error;
}

async function buildMusicServiceDeps(
  settings: ElevenLabsSettingsService,
  finetuneSelection: MusicFinetuneSelectionService,
  signal: AbortSignal,
  onProgress?: (phase: import("@composer/desktop/shared/music-progress-schema").MusicProgressPhase, metrics?: {
    audioChunkCount?: number;
    decodedAudioBytes?: number;
  }) => void,
) {
  const apiKey = await settings.resolveApiKey();
  const selectedFinetune = await finetuneSelection.resolveForGeneration();
  return {
    env: { ELEVENLABS_API_KEY: apiKey },
    signal,
    selectedFinetune,
    ...(onProgress ? { onProgress } : {}),
  };
}

export function registerMusicIpcHandlers(
  trustedWindow: TrustedWindow,
  service: ProjectService,
  settings: ElevenLabsSettingsService,
  finetuneSelection: MusicFinetuneSelectionService,
  registry: MusicRequestRegistry = defaultMusicRequestRegistry,
): void {
  ipcMain.handle(IPC_CHANNELS.musicGenerate, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicGenerationRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    const progress = createMusicProgressEmitter({
      sender: event.sender,
      requestId: request.requestId,
      channel: IPC_CHANNELS.musicProgress,
    });
    try {
      const musicDeps = await buildMusicServiceDeps(
        settings,
        finetuneSelection,
        signal,
        (phase, metrics) => progress.emit(phase, metrics),
      );
      const generation = await generateMusicWithDetailedStream(request, musicDeps);
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      let generationSuccess;
      try {
        generationSuccess = parseMusicGenerationSuccessMetadata(
          generation.metadata,
        );
      } catch {
        return toMusicIpcResult<ImportedAudioFile>(
          new MusicGenerationError(
            "ElevenLabs returned invalid generation metadata.",
          ),
        );
      }
      const imported = await service.importAudioFromBytes(
        `eleven-music-${Date.now()}.mp3`,
        generation.audio,
        request.projectGeneration,
      );
      const result = await discardImportedAudioIfCancelled(
        service,
        signal,
        {
          ...imported,
          generationSuccess,
        },
        request.projectGeneration,
      );
      progress.emit("complete", generation.streamMetrics);
      return result;
    } catch (error) {
      if (error instanceof MusicCancelledError) {
        throw error;
      }
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      return toMusicIpcResult<ImportedAudioFile>(error);
    } finally {
      progress.release();
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicInpaint, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicInpaintRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      const musicDeps = await buildMusicServiceDeps(
        settings,
        finetuneSelection,
        signal,
      );
      const outcome = await inpaintMusic(request, {
        ...musicDeps,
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

  ipcMain.handle(
    IPC_CHANNELS.musicGenerateWithReference,
    async (event, input: unknown) => {
      trustedWindow(event);
      const request = musicReferenceConditioningRequestSchema.parse(input);
      const signal = registry.register(request.requestId);
      try {
        const musicDeps = await buildMusicServiceDeps(
          settings,
          finetuneSelection,
          signal,
        );
        const outcome = await generateMusicWithReference(request, {
          ...musicDeps,
          readAsset: (assetPath, readSignal) =>
            service.readProjectAssetBytes(
              assetPath,
              request.projectGeneration,
              readSignal,
            ),
        });
        if (isMusicReferenceConditioningConfirmationRequiredEnvelope(outcome)) {
          return outcome;
        }
        if (signal.aborted) {
          throw new MusicCancelledError();
        }
        const imported = await service.importAudioFromBytes(
          `eleven-reference-${Date.now()}.mp3`,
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
    },
  );

  ipcMain.handle(IPC_CHANNELS.musicSeparateStems, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicStemSeparationRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      const apiKey = await settings.resolveApiKey();
      const outcome = await separateMusicStems(request, {
        env: { ELEVENLABS_API_KEY: apiKey },
        signal,
        readAsset: (assetPath, readSignal) =>
          service.readProjectAssetBytes(
            assetPath,
            request.projectGeneration,
            readSignal,
          ),
      });
      if (isMusicStemSeparationConfirmationRequiredEnvelope(outcome)) {
        return outcome;
      }
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      return await importStemSeparationStems(
        service,
        {
          projectGeneration: request.projectGeneration,
          requestId: request.requestId,
        },
        outcome,
        signal,
      );
    } catch (error) {
      if (error instanceof MusicCancelledError) {
        throw error;
      }
      if (error instanceof MusicNotConfiguredError) {
        throw error;
      }
      return toMusicIpcResult<MusicStemSeparationSuccess>(error);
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
