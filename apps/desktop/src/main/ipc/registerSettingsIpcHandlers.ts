import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { OpenAiSettingsService } from "../openai-settings-service";
import type { TrustedWindow } from "./trusted-window";

export function registerSettingsIpcHandlers(
  trustedWindow: TrustedWindow,
  elevenLabsSettings: ElevenLabsSettingsService,
  openAiSettings: OpenAiSettingsService,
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
}
