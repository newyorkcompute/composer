import {
  MUSIC_PROVIDER_CAPABILITIES,
  musicUsd,
  type MusicProviderCapabilities,
  type MusicProviderCapability,
} from "@composer/ai-music/music-provider";
import type { MusicGenerationRequest } from "@composer/ai-music/music-generation-schema";
import type { MusicLayerRequest, MusicLayerResult } from "@composer/ai-music/music-layer-schema";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import type { SongTaskDeps } from "@composer/ai-music/song-task";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { ApiKeySettingsService } from "../api-key-settings-service";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
} from "./music-audio-provider";

type PromptRequest = Extract<MusicGenerationRequest, { prompt: string }>;

export interface WholeSongProviderDeps {
  id: "acemusic" | "mureka" | "codex";
  generate: (request: PromptRequest, deps: SongTaskDeps) => Promise<MusicGenerationResult>;
  /** Writes a part that goes with a song, if the service can. */
  addPart?: (request: MusicLayerRequest, deps: SongTaskDeps) => Promise<MusicGenerationResult>;
  /** Missing for a service that takes no key. */
  settings?: Pick<ApiKeySettingsService, "resolveApiKey">;
  onSpend?: ReportSpend;
}

/** A service that only writes new music, and some also a part to go with a song. It can't change a song. */
export class WholeSongProvider implements MusicAudioProvider {
  readonly id: WholeSongProviderDeps["id"];
  readonly capabilities: MusicProviderCapabilities;

  constructor(private readonly deps: WholeSongProviderDeps) {
    this.id = deps.id;
    this.capabilities = MUSIC_PROVIDER_CAPABILITIES[deps.id];
  }

  async generate(
    request: MusicGenerationRequest,
    session: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    if (!("prompt" in request)) return this.refuse("compositionPlan");
    return this.deps.generate(request, await this.taskDeps(session, musicUsd(this.id)));
  }

  async addLayer(request: MusicLayerRequest, session: MusicProviderSession): Promise<MusicLayerResult> {
    if (!this.deps.addPart) return this.refuse("addLayer");
    const { audio, metadata } = await this.deps.addPart(
      request,
      await this.taskDeps(session, musicUsd(this.id, { isPart: true })),
    );
    return { layer: audio, generationSuccess: metadata };
  }

  inpaint = () => this.refuse("inpaint");
  extend = () => this.refuse("inpaint");
  generateWithReference = () => this.refuse("referenceConditioning");
  separateStems = () => this.refuse("stemSeparation");
  draftPlan = () => this.refuse("compositionPlan");

  private async taskDeps({ signal }: MusicProviderSession, usd: number | null): Promise<SongTaskDeps> {
    return {
      apiKey: (await this.deps.settings?.resolveApiKey()) ?? "",
      signal,
      onCharge: () => this.deps.onSpend?.({ kind: "music", usd }),
    };
  }

  private async refuse(capability: MusicProviderCapability): Promise<never> {
    throw new MusicCapabilityUnsupportedError(this.id, capability);
  }
}
