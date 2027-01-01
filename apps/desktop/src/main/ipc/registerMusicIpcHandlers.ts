import { detectAudioSignature } from "@composer/desktop/shared/import-file-signatures";
import path from "node:path";
import { ipcMain } from "electron";

import {
  isMusicGenerationError,
  MusicCancelledError,
  MusicGenerationError,
  type MusicProviderFailureEnvelope,
  toMusicProviderFailureEnvelope,
} from "@composer/ai-music/errors";
import type { CompositionPlan } from "@composer/song/composition-plan";
import { musicInpaintRequestSchema } from "@composer/desktop/shared/music-inpaint-schema";
import { musicExtendRequestSchema } from "@composer/desktop/shared/music-extend-schema";
import {
  musicLayerRequestSchema,
  type MusicLayerResult,
} from "@composer/ai-music/music-layer-schema";
import {
  musicListenRequestSchema,
  type MusicListenResult,
} from "@composer/desktop/shared/music-listen-schema";
import { musicReferenceConditioningRequestSchema } from "@composer/desktop/shared/music-reference-conditioning-schema";
import {
  musicStemSeparationRequestSchema,
  type MusicStemSeparationSuccess,
} from "@composer/desktop/shared/music-stem-separation-schema";
import type { ImportedAudioFile } from "../../shared/ipc";
import {
  parseMusicGenerationSuccessMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  musicRequestIdSchema,
} from "@composer/ai-music/music-generation-schema";
import { IPC_CHANNELS } from "../../shared/ipc";
import { isSpliceAsset, SPLICE_AI_REFUSAL } from "../../shared/splice";
import { stemModelFileRequestSchema } from "../../shared/stem-model";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
} from "../music-providers";
import { createMusicProgressEmitter } from "../music-progress-emitter";
import { MusicRequestRegistry } from "../music-request-registry";
import type { MusicGenerationResult, TimedSection } from "@composer/ai-music/result";
import type { MusicStemSeparationResult } from "../music-service";
import type { GeneratedAudio, GeneratedLibrary } from "../generated-library";
import { StaleImportError, type ProjectService } from "../project-service";
import type { ProjectWindow } from "../project-window";
import type { StemModelStore } from "../stem-model-store";
import type { TrustedWindow } from "./trusted-window";

const defaultMusicRequestRegistry = new MusicRequestRegistry();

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
      if (signal.aborted) throw new MusicCancelledError();
      const imported = await service.importAudioFromBytes(
        stem.fileName,
        stem.bytes,
        request.projectGeneration,
      );
      importedStems.push(imported);
    }
    if (signal.aborted) throw new MusicCancelledError();

    return {
      stems: importedStems.map((imported, index) => ({
        name: imported.name,
        assetPath: imported.assetPath,
        url: imported.url,
        stemLabel: outcome.stems[index]?.label ?? imported.name,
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

/** Turns a provider failure into a result. Anything else, such as a cancel, is thrown on. */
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

/** Splice's terms keep its sounds away from generative AI. */
function refuseSpliceAudio(assetPath: string): MusicProviderFailureEnvelope | null {
  return isSpliceAsset(assetPath)
    ? toMusicProviderFailureEnvelope(new MusicGenerationError(SPLICE_AI_REFUSAL))
    : null;
}

function assetBasename(
  providerId: string,
  kind: string,
  audio: Uint8Array,
): string {
  const extension = detectAudioSignature(audio) ?? "mp3";
  return `${providerId}-${kind}-${Date.now()}.${extension}`;
}

/** What was asked for: the description, or else the styles. */
function stylePrompt({ text, positiveStyles }: { text: string; positiveStyles: string[] }): string {
  return text.trim() || positiveStyles.join(", ");
}

function planPrompt({ chunks }: CompositionPlan): string {
  const written = chunks.find((chunk) => chunk.kind === "generation");
  return written ? stylePrompt(written) : "";
}

export function registerMusicIpcHandlers(
  trustedWindow: TrustedWindow,
  generatedLibrary: Pick<GeneratedLibrary, "keep">,
  stemModel: Pick<StemModelStore, "read" | "isSaved" | "download">,
  registry: MusicRequestRegistry = defaultMusicRequestRegistry,
): void {
  /** Closing the window asks first until `endMusic`, because music costs money. */
  const startMusic = (window: ProjectWindow, requestId: string): AbortSignal => {
    const signal = registry.register(requestId);
    window.musicRequests.add(requestId);
    return signal;
  };
  const endMusic = (window: ProjectWindow, requestId: string): void => {
    window.musicRequests.delete(requestId);
    registry.release(requestId);
  };

  /** Also keeps a copy that every project can use. That copy failing never fails the import. */
  const keepForAllProjects = (
    service: ProjectService,
    generation: Omit<GeneratedAudio, "sourceFile">,
    assetPath?: string,
  ) => {
    void service
      .withProjectFolder(async (directory) => {
        await generatedLibrary.keep({
          ...generation,
          sourceFile: assetPath && path.join(directory, assetPath),
        });
      })
      .catch((error: unknown) => {
        console.error("Could not keep generated audio for other projects:", error);
      });
  };

  const importGenerated = async ({
    service,
    provider,
    kind,
    prompt,
    audio,
    generationSuccess,
    songSections,
    projectGeneration,
    signal,
  }: {
    service: ProjectService;
    provider: MusicAudioProvider;
    kind: string;
    prompt: string;
    audio: Uint8Array;
    generationSuccess: MusicGenerationSuccessMetadata;
    songSections?: readonly TimedSection[];
    projectGeneration: number;
    signal: AbortSignal;
  }): Promise<ImportedAudioFile> => {
    const imported = await service
      .importAudioFromBytes(assetBasename(provider.id, kind, audio), audio, projectGeneration)
      .catch((error: unknown) => {
        // The song was opened again meanwhile, as after a restart of the window. This is paid for.
        if (error instanceof StaleImportError) keepForAllProjects(service, { audio, prompt, providerId: provider.id });
        throw error;
      });
    const result = await discardImportedAudioIfCancelled(
      service,
      signal,
      { ...imported, generationSuccess, ...(songSections && { songSections }) },
      projectGeneration,
    );
    keepForAllProjects(service, { audio, prompt, providerId: provider.id }, imported.assetPath);
    return result;
  };

  ipcMain.handle(IPC_CHANNELS.musicGenerate, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const { musicProviders, projectService } = window.services;
    const request = musicGenerationRequestSchema.parse(input);
    const signal = startMusic(window, request.requestId);
    const progress = createMusicProgressEmitter({
      sender: event.sender,
      requestId: request.requestId,
      channel: IPC_CHANNELS.musicProgress,
    });
    try {
      const provider = await musicProviders.getFor(
        "prompt" in request ? "promptGenerate" : "compositionPlan",
        "prompt" in request ? request.providerId : undefined,
      );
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
      const result = await importGenerated({
        service: projectService,
        provider,
        kind: "music",
        prompt: "prompt" in request ? request.prompt : planPrompt(request.compositionPlan),
        audio: generation.audio,
        generationSuccess,
        songSections: generation.sections,
        projectGeneration: request.projectGeneration,
        signal,
      });
      progress.emit("complete", generation.streamMetrics);
      return result;
    } catch (error) {
      return toMusicIpcResult<ImportedAudioFile>(error);
    } finally {
      progress.release();
      endMusic(window, request.requestId);
    }
  });

  /** Changes a clip's own audio, and imports the version that comes back. */
  const editClipAudio = async (
    window: ProjectWindow,
    request: { requestId: string; projectGeneration: number },
    kind: "inpaint" | "extend",
    prompt: string,
    getProvider: () => Promise<MusicAudioProvider>,
    edit: (
      provider: MusicAudioProvider,
      session: MusicProviderSession,
    ) => Promise<MusicGenerationResult>,
  ) => {
    const { projectService } = window.services;
    const signal = startMusic(window, request.requestId);
    try {
      const provider = await getProvider();
      const outcome = await edit(provider, {
        signal,
        readAsset: (assetPath, readSignal) =>
          projectService.readProjectAssetBytes(
            assetPath,
            request.projectGeneration,
            readSignal,
          ),
      });
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      return await importGenerated({
        service: projectService,
        provider,
        kind,
        prompt,
        audio: outcome.audio,
        generationSuccess: parseMusicGenerationSuccessMetadata(outcome.metadata),
        projectGeneration: request.projectGeneration,
        signal,
      });
    } catch (error) {
      return toMusicIpcResult<ImportedAudioFile>(error);
    } finally {
      endMusic(window, request.requestId);
    }
  };

  ipcMain.handle(IPC_CHANNELS.musicInpaint, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const request = musicInpaintRequestSchema.parse(input);
    const refusal = refuseSpliceAudio(request.assetPath);
    if (refusal) return refusal;
    return editClipAudio(
      window,
      request,
      "inpaint",
      stylePrompt(request.replacement),
      () => window.services.musicProviders.getFor("inpaint"),
      (provider, session) => provider.inpaint(request, session),
    );
  });

  ipcMain.handle(IPC_CHANNELS.musicExtend, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const request = musicExtendRequestSchema.parse(input);
    const refusal = refuseSpliceAudio(request.assetPath);
    if (refusal) return refusal;
    return editClipAudio(
      window,
      request,
      "extend",
      request.prompt,
      () => window.services.musicProviders.getFor("inpaint", request.sourceProviderId),
      (provider, session) => provider.extend(request, session),
    );
  });

  ipcMain.handle(
    IPC_CHANNELS.musicGenerateWithReference,
    async (event, input: unknown) => {
      const window = trustedWindow(event);
      const { musicProviders, projectService } = window.services;
      const request = musicReferenceConditioningRequestSchema.parse(input);
      const refusal = refuseSpliceAudio(request.assetPath);
      if (refusal) return refusal;
      const signal = startMusic(window, request.requestId);
      try {
        const provider = await musicProviders.getFor("referenceConditioning");
        const outcome = await provider.generateWithReference(request, {
          signal,
          readAsset: (assetPath, readSignal) =>
            projectService.readProjectAssetBytes(
              assetPath,
              request.projectGeneration,
              readSignal,
            ),
        });
        if (signal.aborted) {
          throw new MusicCancelledError();
        }
        return await importGenerated({
          service: projectService,
          provider,
          kind: "reference",
          prompt: stylePrompt(request.generation),
          audio: outcome.audio,
          generationSuccess: parseMusicGenerationSuccessMetadata(outcome.metadata),
          projectGeneration: request.projectGeneration,
          signal,
        });
      } catch (error) {
        return toMusicIpcResult<ImportedAudioFile>(error);
      } finally {
        endMusic(window, request.requestId);
      }
    },
  );

  ipcMain.handle(IPC_CHANNELS.musicAddLayer, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const { musicProviders, projectService } = window.services;
    const request = musicLayerRequestSchema.parse(input);
    const signal = startMusic(window, request.requestId);
    try {
      const provider = musicProviders.get(request.providerId);
      const result = await provider.addLayer(request, { signal });
      // The arrangement is paid for too, and the window may fail to take the part out of it.
      const audio = result.layer ?? result.arrangement;
      if (!signal.aborted && audio) {
        keepForAllProjects(projectService, {
          audio,
          prompt: `${result.layer ? "" : "Mix with "}${request.part}: ${request.description}`,
          providerId: provider.id,
        });
      }
      return result;
    } catch (error) {
      return toMusicIpcResult<MusicLayerResult>(error);
    } finally {
      endMusic(window, request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicListen, async (event, input: unknown) => {
    const { audioListening } = trustedWindow(event).services;
    const request = musicListenRequestSchema.parse(input);
    const signal = registry.register(request.requestId);
    try {
      return await audioListening.listen(request, signal);
    } catch (error) {
      return toMusicIpcResult<MusicListenResult>(error);
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicSeparateStems, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const { musicProviders, projectService } = window.services;
    const request = musicStemSeparationRequestSchema.parse(input);
    const refusal = refuseSpliceAudio(request.assetPath);
    if (refusal) return refusal;
    const signal = startMusic(window, request.requestId);
    try {
      const provider = await musicProviders.getFor("stemSeparation");
      const outcome = await provider.separateStems(request, {
        signal,
        readAsset: (assetPath, readSignal) =>
          projectService.readProjectAssetBytes(
            assetPath,
            request.projectGeneration,
            readSignal,
          ),
      });
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      const keepStems = (separated?: MusicStemSeparationSuccess) =>
        outcome.stems.forEach(({ label, bytes }, index) => {
          keepForAllProjects(
            projectService,
            { audio: bytes, prompt: `${label} stem`, providerId: provider.id },
            separated?.stems[index]?.assetPath,
          );
        });
      const separated = await importStemSeparationStems(
        projectService,
        {
          projectGeneration: request.projectGeneration,
          requestId: request.requestId,
        },
        outcome,
        signal,
      ).catch((error: unknown) => {
        if (error instanceof StaleImportError) keepStems();
        throw error;
      });
      keepStems(separated);
      return separated;
    } catch (error) {
      return toMusicIpcResult<MusicStemSeparationSuccess>(error);
    } finally {
      endMusic(window, request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicStemModelSaved, async (event) => {
    trustedWindow(event);
    return await stemModel.isSaved();
  });

  ipcMain.handle(IPC_CHANNELS.musicStemModelDownload, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const requestId = musicRequestIdSchema.parse(input);
    const signal = registry.register(requestId);
    let shownPercent = -1;
    try {
      await stemModel.download(signal, (fraction) => {
        const percent = Math.floor(fraction * 100);
        if (percent === shownPercent) return;
        shownPercent = percent;
        window.send(IPC_CHANNELS.musicStemModelProgress, fraction);
      });
      return null;
    } catch (error) {
      return toMusicIpcResult<null>(error);
    } finally {
      registry.release(requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicStemModelFile, async (event, input: unknown) => {
    trustedWindow(event);
    const { requestId, index } = stemModelFileRequestSchema.parse(input);
    const signal = registry.register(requestId);
    try {
      return await stemModel.read(index, signal);
    } catch (error) {
      return toMusicIpcResult<Uint8Array>(error);
    } finally {
      registry.release(requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicPlan, async (event, input: unknown) => {
    const { musicProviders } = trustedWindow(event).services;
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
      return toMusicIpcResult<CompositionPlan>(error);
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicCancel, async (event, requestId: unknown) => {
    trustedWindow(event);
    registry.cancel(musicRequestIdSchema.parse(requestId));
  });
}
