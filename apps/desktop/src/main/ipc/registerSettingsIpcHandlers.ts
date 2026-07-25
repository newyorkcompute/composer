import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../../shared/ipc";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { TrustedWindow } from "./trusted-window";

export function registerSettingsIpcHandlers(
  trustedWindow: TrustedWindow,
  settings: ElevenLabsSettingsService,
): void {
  ipcMain.handle(IPC_CHANNELS.settingsGetElevenLabs, (event) => {
    trustedWindow(event);
    return settings.getStatus();
  });
  ipcMain.handle(
    IPC_CHANNELS.settingsSetElevenLabs,
    (event, apiKey: unknown) => {
      trustedWindow(event);
      return settings.setApiKey(apiKey);
    },
  );
  ipcMain.handle(IPC_CHANNELS.settingsRemoveElevenLabs, (event) => {
    trustedWindow(event);
    return settings.removeApiKey();
  });
  ipcMain.handle(IPC_CHANNELS.settingsTestElevenLabs, (event) => {
    trustedWindow(event);
    return settings.testConnection();
  });
}
