import { createTrustedWindow } from "./trusted-window";
import { registerAgentIpcHandlers } from "./registerAgentIpcHandlers";
import { registerChatIpcHandlers } from "./registerChatIpcHandlers";
import { registerCloseIpcHandlers } from "./registerCloseIpcHandlers";
import { registerImportExportIpcHandlers } from "./registerImportExportIpcHandlers";
import { registerMusicFinetuneIpcHandlers } from "./registerMusicFinetuneIpcHandlers";
import { registerMcpIpcHandlers } from "./registerMcpIpcHandlers";
import { registerMusicIpcHandlers } from "./registerMusicIpcHandlers";
import { registerProjectIpcHandlers } from "./registerProjectIpcHandlers";
import { registerSampleLibraryIpcHandlers } from "./registerSampleLibraryIpcHandlers";
import { registerPluginHostIpcHandlers } from "./registerPluginHostIpcHandlers";
import { registerSettingsIpcHandlers } from "./registerSettingsIpcHandlers";
import type { RegisterIpcHandlersDeps } from "./types";

export function registerIpcHandlers(deps: RegisterIpcHandlersDeps): void {
  const trustedWindow = createTrustedWindow(deps.getMainWindow);

  registerAgentIpcHandlers(trustedWindow, deps.agentService, deps.openAiSettings);
  registerMusicIpcHandlers(
    trustedWindow,
    deps.projectService,
    deps.settings,
    deps.finetuneSelection,
  );
  registerMusicFinetuneIpcHandlers(
    trustedWindow,
    deps.finetuneService,
    deps.finetuneSelection,
  );
  registerSettingsIpcHandlers(
    trustedWindow,
    deps.settings,
    deps.openAiSettings,
  );
  registerProjectIpcHandlers(
    trustedWindow,
    deps.projectService,
    deps.appState,
    deps.rebuildApplicationMenu,
    deps.dialogError,
    deps.syncEditHistoryMenuState,
  );
  registerImportExportIpcHandlers(trustedWindow, deps.projectService);
  registerSampleLibraryIpcHandlers(
    trustedWindow,
    deps.sampleLibrary,
    deps.projectService,
  );
  registerPluginHostIpcHandlers(trustedWindow, deps.pluginHost);
  registerCloseIpcHandlers(
    trustedWindow,
    deps.getMainWindow,
    deps.appState,
  );
  registerChatIpcHandlers(trustedWindow, deps.chatStore);
  registerMcpIpcHandlers(trustedWindow, deps.mcpServer, deps.toolBridge);
}
