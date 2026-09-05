import { ipcMain } from "electron";

import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  musicRequestIdSchema,
} from "../../shared/music-generation-schema";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import { MusicRequestRegistry } from "../music-request-registry";
import { draftCompositionPlan, generateMusic } from "../music-service";
import type { ProjectService } from "../project-service";
import type { TrustedWindow } from "./trusted-window";

const defaultMusicRequestRegistry = new MusicRequestRegistry();

function parseMusicCancelRequestId(requestId: unknown): string {
  return musicRequestIdSchema.parse(requestId);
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
      const audio = await generateMusic(request, {
        env: { ELEVENLABS_API_KEY: apiKey },
        signal,
      });
      if (signal.aborted) {
        throw new MusicCancelledError();
      }
      return service.importAudioFromBytes(
        `eleven-music-${Date.now()}.mp3`,
        audio,
        request.projectGeneration,
      );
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
    } finally {
      registry.release(request.requestId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.musicCancel, async (event, requestId: unknown) => {
    trustedWindow(event);
    registry.cancel(parseMusicCancelRequestId(requestId));
  });
}
