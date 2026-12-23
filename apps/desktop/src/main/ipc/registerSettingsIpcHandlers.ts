import { ipcMain } from "electron";

import { chatProviderIdSchema } from "../../shared/chat-provider";
import { musicProviderIdSchema } from "../../shared/music-provider-settings";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { ChatProviderService } from "../chat-provider-service";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { GeminiSettingsService } from "../gemini-settings-service";
import type { MusicProviderRegistry } from "../music-providers";
import type { OpenAiSettingsService } from "../openai-settings-service";
import type { ProjectsFolder } from "../projects-folder";
import type { TrustedWindow } from "./trusted-window";

export function registerSettingsIpcHandlers(
  trustedWindow: TrustedWindow,
  elevenLabsSettings: ElevenLabsSettingsService,
  openAiSettings: OpenAiSettingsService,
  geminiSettings: GeminiSettingsService,
  musicProviders: MusicProviderRegistry,
  chatProvider: ChatProviderService,
  projectsFolder: ProjectsFolder,
): void {
  ipcMain.handle(IPC_CHANNELS.settingsGetElevenLabs, (event) => {
    trustedWindow(event);
    return elevenLabsSettings.getStatus();
  });
  ipcMain.handle(
    IPC_CHANNELS.settingsSetElevenLabs,
    (event, apiKey: unknown) => {
      trustedWindow(event);
      return elevenLabsSettings.setApiKey(apiKey);
    },
  );
  ipcMain.handle(IPC_CHANNELS.settingsRemoveElevenLabs, (event) => {
    trustedWindow(event);
    return elevenLabsSettings.removeApiKey();
  });
  ipcMain.handle(IPC_CHANNELS.settingsTestElevenLabs, (event) => {
    trustedWindow(event);
    return elevenLabsSettings.testConnection();
  });

  ipcMain.handle(IPC_CHANNELS.settingsGetOpenAi, (event) => {
    trustedWindow(event);
    return openAiSettings.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsSetOpenAi, (event, input: unknown) => {
    trustedWindow(event);
    return openAiSettings.setConfig(input);
  });
  ipcMain.handle(IPC_CHANNELS.settingsRemoveOpenAi, (event) => {
    trustedWindow(event);
    return openAiSettings.removeConfig();
  });
  ipcMain.handle(IPC_CHANNELS.settingsTestOpenAi, (event) => {
    trustedWindow(event);
    return openAiSettings.testConnection();
  });

  ipcMain.handle(IPC_CHANNELS.settingsGetGemini, (event) => {
    trustedWindow(event);
    return geminiSettings.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsSetGemini, (event, apiKey: unknown) => {
    trustedWindow(event);
    return geminiSettings.setApiKey(apiKey);
  });
  ipcMain.handle(IPC_CHANNELS.settingsRemoveGemini, (event) => {
    trustedWindow(event);
    return geminiSettings.removeApiKey();
  });
  ipcMain.handle(IPC_CHANNELS.settingsTestGemini, (event) => {
    trustedWindow(event);
    return geminiSettings.testConnection();
  });

  ipcMain.handle(IPC_CHANNELS.settingsGetMusicProvider, async (event) => {
    trustedWindow(event);
    return { activeProviderId: await musicProviders.getActiveProviderId() };
  });
  ipcMain.handle(
    IPC_CHANNELS.settingsSetMusicProvider,
    async (event, providerId: unknown) => {
      trustedWindow(event);
      const activeProviderId = musicProviderIdSchema.parse(providerId);
      await musicProviders.select(activeProviderId);
      return { activeProviderId };
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.settingsSetChatProvider,
    (event, providerId: unknown) => {
      trustedWindow(event);
      return chatProvider.select(chatProviderIdSchema.parse(providerId));
    },
  );

  ipcMain.handle(IPC_CHANNELS.settingsGetProjectsFolder, (event) => {
    trustedWindow(event);
    return projectsFolder.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsChooseProjectsFolder, (event) =>
    projectsFolder.choose(trustedWindow(event)),
  );
  ipcMain.handle(IPC_CHANNELS.settingsResetProjectsFolder, (event) => {
    trustedWindow(event);
    return projectsFolder.reset();
  });
}
