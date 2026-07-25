import { ipcMain } from "electron";

import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
} from "../../shared/music-generation-schema";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import { draftCompositionPlan, generateMusic } from "../music-service";
import type { ProjectService } from "../project-service";
import type { TrustedWindow } from "./trusted-window";

export function registerMusicIpcHandlers(
  trustedWindow: TrustedWindow,
  service: ProjectService,
  settings: ElevenLabsSettingsService,
): void {
  ipcMain.handle(IPC_CHANNELS.musicGenerate, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicGenerationRequestSchema.parse(input);
    const apiKey = await settings.resolveApiKey();
    const audio = await generateMusic(request, {
      env: { ELEVENLABS_API_KEY: apiKey },
    });
    return service.importAudioFromBytes(
      `eleven-music-${Date.now()}.mp3`,
      audio,
      request.projectGeneration,
    );
  });

  ipcMain.handle(IPC_CHANNELS.musicPlan, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicPlanRequestSchema.parse(input);
    const apiKey = await settings.resolveApiKey();
    return draftCompositionPlan(request, {
      env: { ELEVENLABS_API_KEY: apiKey },
    });
  });
}
