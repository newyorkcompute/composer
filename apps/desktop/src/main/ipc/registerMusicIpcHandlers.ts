import { detectAudioSignature } from "@composer/desktop/shared/import-file-signatures";
import { ipcMain } from "electron";

import {
  isMusicGenerationError,
  MusicGenerationError,
  toMusicProviderFailureEnvelope,
  type MusicProviderFailureEnvelope,
} from "@composer/desktop/shared/music-generation-failure";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import type { CompositionPlan } from "@composer/song/composition-plan";
import {
  isMusicInpaintConfirmationRequiredEnvelope,
  musicInpaintRequestSchema,
} from "@composer/desktop/shared/music-inpaint-schema";
import { musicExtendRequestSchema } from "@composer/desktop/shared/music-extend-schema";
import {
  musicLayerRequestSchema,
  type MusicLayerResult,
} from "@composer/desktop/shared/music-layer-schema";
import {
  musicListenRequestSchema,
  type MusicListenResult,
} from "@composer/desktop/shared/music-listen-schema";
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
import { parseMusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  musicRequestIdSchema,
} from "../../shared/music-generation-schema";
import { IPC_CHANNELS } from "../../shared/ipc";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
  type MusicProviderRegistry,
} from "../music-providers";
import { createMusicProgressEmitter } from "../music-progress-emitter";
import { MusicRequestRegistry } from "../music-request-registry";
import {
  MusicNotConfiguredError,
  type MusicInpaintOutcome,
  type MusicStemSeparationResult,
} from "../music-service";
import type { AudioListeningService } from "../audio-listening-service";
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
  outcome: MusicStemSeparationResult,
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
  if (error instanceof MusicCapabilityUnsupportedError) {
    return toMusicProviderFailureEnvelope(new MusicGenerationError(error.message));
  }
  throw error;
}

function assetBasename(
  providerId: string,
  kind: string,
  audio: Uint8Array,
): string {
  const extension = detectAudioSignature(audio) ?? "mp3";
  return `${providerId}-${kind}-${Date.now()}.${extension}`;
}

export function registerMusicIpcHandlers(
  trustedWindow: TrustedWindow,
  service: ProjectService,
  musicProviders: MusicProviderRegistry,
  audioListening: Pick<AudioListeningService, "listen">,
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
    const provider = await musicProviders.getFor(
      "prompt" in request ? "promptGenerate" : "compositionPlan",
    );
    try {
      const { promptPathMaxMs } = provider.capabilities.duration;
      if ("prompt" in request && request.musicLengthMs > promptPathMaxMs) {
        throw new MusicGenerationError(
          `This music provider can generate up to ${promptPathMaxMs / 1000} seconds from a prompt.`,
        );
      }
      const generation = await provider.generate(request, {
        signal,
        onProgress: (phase, metrics) => progress.emit(phase, metrics),
      });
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
            "Music provider returned invalid generation metadata.",
          ),
        );
      }
      const imported = await service.importAudioFromBytes(
        assetBasename(provider.id, "music", generation.audio),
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

  /** Changes a clip's own audio, and imports the version that comes back. */
  const editClipAudio = async (
    request: { requestId: string; projectGeneration: number },
    kind: "inpaint" | "extend",
    getProvider: () => Promise<MusicAudioProvider>,
    edit: (
      provider: MusicAudioProvider,
      session: MusicProviderSession,
    ) => Promise<MusicInpaintOutcome>,
  ) => {
    const signal = registry.register(request.requestId);
    try {
      const provider = await getProvider();
      const outcome = await edit(provider, {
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
        assetBasename(provider.id, kind, outcome.audio),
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
  };

  ipcMain.handle(IPC_CHANNELS.musicInpaint, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicInpaintRequestSchema.parse(input);
    return editClipAudio(
      request,
      "inpaint",
      () => musicProviders.getFor("inpaint"),
      (provider, session) => provider.inpaint(request, session),
    );
  });

  ipcMain.handle(IPC_CHANNELS.musicExtend, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicExtendRequestSchema.parse(input);
    return editClipAudio(
      request,
      "extend",
      () => musicProviders.getFor("inpaint", request.sourceProviderId),
      (provider, session) => provider.extend(request, session),
    );
  });

  ipcMain.handle(
    IPC_CHANNELS.musicGenerateWithReference,
    async (event, input: unknown) => {
      trustedWindow(event);
      const request = musicReferenceConditioningRequestSchema.parse(input);
      const signal = registry.register(request.requestId);
      const provider = await musicProviders.getFor("referenceConditioning");
      try {
        const outcome = await provider.generateWithReference(request, {
          signal,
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
          assetBasename(provider.id, "reference", outcome.audio),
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

  ipcMain.handle(IPC_CHANNELS.musicAddLayer, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicLayerRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      const provider = await musicProviders.getFor("addLayer");
      return await provider.addLayer(request, { signal });
    } catch (error) {
      if (
        error instanceof MusicCancelledError ||
        error instanceof MusicNotConfiguredError
      ) {
        throw error;
      }
      return toMusicIpcResult<MusicLayerResult>(error);
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicListen, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicListenRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      return await audioListening.listen(request, signal);
    } catch (error) {
      if (
        error instanceof MusicCancelledError ||
        error instanceof MusicNotConfiguredError
      ) {
        throw error;
      }
      return toMusicIpcResult<MusicListenResult>(error);
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicSeparateStems, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicStemSeparationRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    const provider = await musicProviders.getFor("stemSeparation");
    try {
      const outcome = await provider.separateStems(request, {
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
    const provider = await musicProviders.getFor("compositionPlan");
    try {
      const plan = await provider.draftPlan(request, { signal });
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
      return toMusicIpcResult<CompositionPlan>(error);
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicCancel, async (event, requestId: unknown) => {
    trustedWindow(event);
    registry.cancel(parseMusicCancelRequestId(requestId));
  });
}
