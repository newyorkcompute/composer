import { ipcMain } from "electron";

import { chatModelChoiceSchema } from "@composer/assistant/chat-models";
import { appearanceSchema } from "../../shared/appearance";
import { interfaceSizeSchema } from "../../shared/interface-size";
import { musicProviderIdSchema } from "../../shared/music-provider-settings";
import { IPC_CHANNELS } from "../../shared/ipc";
import type { AceMusicSettingsService } from "../ace-music-settings-service";
import type { Codex } from "../codex/codex";
import type { MurekaSettingsService } from "../mureka-settings-service";
import type { AnthropicSettingsService } from "../anthropic-settings-service";
import type { AppearanceSetting } from "../appearance-setting";
import type { ChatProviderService } from "../chat-provider-service";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { GeminiSettingsService } from "../gemini-settings-service";
import { getInterfaceSize, setInterfaceSize } from "../interface-size";
import type { OpenAiSettingsService } from "../openai-settings-service";
import type { ProjectsFolder } from "../projects-folder";
import type { Welcome } from "../welcome";
import type { TrustedWindow } from "./trusted-window";

export function registerSettingsIpcHandlers(
  trustedWindow: TrustedWindow,
  elevenLabsSettings: ElevenLabsSettingsService,
  openAiSettings: OpenAiSettingsService,
  geminiSettings: GeminiSettingsService,
  aceMusicSettings: AceMusicSettingsService,
  murekaSettings: MurekaSettingsService,
  codex: Pick<Codex, "getStatus" | "connect" | "disconnect">,
  anthropicSettings: AnthropicSettingsService,
  chatProvider: ChatProviderService,
  projectsFolder: ProjectsFolder,
  appearance: AppearanceSetting,
  welcome: Welcome,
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

  ipcMain.handle(IPC_CHANNELS.settingsGetAnthropic, (event) => {
    trustedWindow(event);
    return anthropicSettings.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsSetAnthropic, (event, apiKey: unknown) => {
    trustedWindow(event);
    return anthropicSettings.setApiKey(apiKey);
  });
  ipcMain.handle(IPC_CHANNELS.settingsRemoveAnthropic, (event) => {
    trustedWindow(event);
    return anthropicSettings.removeApiKey();
  });
  ipcMain.handle(IPC_CHANNELS.settingsTestAnthropic, (event) => {
    trustedWindow(event);
    return anthropicSettings.testConnection();
  });

  ipcMain.handle(IPC_CHANNELS.settingsGetAceMusic, (event) => {
    trustedWindow(event);
    return aceMusicSettings.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsSetAceMusic, (event, apiKey: unknown) => {
    trustedWindow(event);
    return aceMusicSettings.setApiKey(apiKey);
  });
  ipcMain.handle(IPC_CHANNELS.settingsRemoveAceMusic, (event) => {
    trustedWindow(event);
    return aceMusicSettings.removeApiKey();
  });
  ipcMain.handle(IPC_CHANNELS.settingsTestAceMusic, (event) => {
    trustedWindow(event);
    return aceMusicSettings.testConnection();
  });
  ipcMain.handle(IPC_CHANNELS.settingsGetMureka, (event) => {
    trustedWindow(event);
    return murekaSettings.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsSetMureka, (event, apiKey: unknown) => {
    trustedWindow(event);
    return murekaSettings.setApiKey(apiKey);
  });
  ipcMain.handle(IPC_CHANNELS.settingsRemoveMureka, (event) => {
    trustedWindow(event);
    return murekaSettings.removeApiKey();
  });
  ipcMain.handle(IPC_CHANNELS.settingsTestMureka, (event) => {
    trustedWindow(event);
    return murekaSettings.testConnection();
  });
  ipcMain.handle(IPC_CHANNELS.settingsGetCodex, (event) => {
    trustedWindow(event);
    return codex.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsConnectCodex, (event) => {
    trustedWindow(event);
    return codex.connect();
  });
  ipcMain.handle(IPC_CHANNELS.settingsDisconnectCodex, (event) => {
    trustedWindow(event);
    return codex.disconnect();
  });

  ipcMain.handle(IPC_CHANNELS.settingsGetMusicProvider, (event) => {
    return trustedWindow(event).services.musicProviders.getStatus();
  });
  ipcMain.handle(
    IPC_CHANNELS.settingsSetMusicProvider,
    async (event, providerId: unknown) => {
      const { musicProviders } = trustedWindow(event).services;
      await musicProviders.select(musicProviderIdSchema.parse(providerId));
      return musicProviders.getStatus();
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.settingsSetChatModel,
    (event, choice: unknown) => {
      trustedWindow(event);
      return chatProvider.select(chatModelChoiceSchema.parse(choice));
    },
  );

  ipcMain.handle(IPC_CHANNELS.settingsGetAppearance, (event) => {
    trustedWindow(event);
    return appearance.get();
  });
  ipcMain.handle(IPC_CHANNELS.settingsSetAppearance, (event, choice: unknown) => {
    trustedWindow(event);
    return appearance.set(appearanceSchema.parse(choice));
  });

  ipcMain.handle(IPC_CHANNELS.settingsIsWelcomeDue, (event) => {
    trustedWindow(event);
    return welcome.isDue();
  });
  ipcMain.handle(IPC_CHANNELS.settingsFinishWelcome, (event) => {
    trustedWindow(event);
    return welcome.finish();
  });

  ipcMain.handle(IPC_CHANNELS.settingsGetInterfaceSize, (event) =>
    getInterfaceSize(trustedWindow(event).webContents),
  );
  ipcMain.handle(IPC_CHANNELS.settingsSetInterfaceSize, (event, size: unknown) =>
    setInterfaceSize(trustedWindow(event).webContents, interfaceSizeSchema.parse(size)),
  );

  ipcMain.handle(IPC_CHANNELS.settingsGetProjectsFolder, (event) => {
    trustedWindow(event);
    return projectsFolder.getStatus();
  });
  ipcMain.handle(IPC_CHANNELS.settingsChooseProjectsFolder, (event) =>
    projectsFolder.choose(trustedWindow(event).browserWindow),
  );
  ipcMain.handle(IPC_CHANNELS.settingsResetProjectsFolder, (event) => {
    trustedWindow(event);
    return projectsFolder.reset();
  });
}
