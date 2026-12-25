import { createTrustedWindow } from "./trusted-window";
import { registerAgentIpcHandlers } from "./registerAgentIpcHandlers";
import { registerChatIpcHandlers } from "./registerChatIpcHandlers";
import { registerCloseIpcHandlers } from "./registerCloseIpcHandlers";
import { registerImportExportIpcHandlers } from "./registerImportExportIpcHandlers";
import { registerMusicFinetuneIpcHandlers } from "./registerMusicFinetuneIpcHandlers";
import { registerMcpIpcHandlers } from "./registerMcpIpcHandlers";
import { registerMusicIpcHandlers } from "./registerMusicIpcHandlers";
import { registerNativeEngineIpcHandlers } from "./registerNativeEngineIpcHandlers";
import { registerProjectIpcHandlers } from "./registerProjectIpcHandlers";
import { registerSampleLibraryIpcHandlers } from "./registerSampleLibraryIpcHandlers";
import { registerSettingsIpcHandlers } from "./registerSettingsIpcHandlers";
import { registerSpliceIpcHandlers } from "./registerSpliceIpcHandlers";
import type { RegisterIpcHandlersDeps } from "./types";

export function registerIpcHandlers(deps: RegisterIpcHandlersDeps): void {
  const trustedWindow = createTrustedWindow(deps.getMainWindow);

  registerAgentIpcHandlers(trustedWindow, deps.agentService);
  registerMusicIpcHandlers(
    trustedWindow,
    deps.projectService,
    deps.musicProviders,
    deps.audioListening,
    deps.generatedLibrary,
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
    deps.geminiSettings,
    deps.anthropicSettings,
    deps.musicProviders,
    deps.chatProvider,
    deps.projectsFolder,
    deps.appearance,
  );
  registerNativeEngineIpcHandlers(trustedWindow, deps.nativeEngine);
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
    deps.generatedLibrary,
    deps.projectService,
  );
  registerSpliceIpcHandlers(trustedWindow, deps.splice, deps.projectService);
  registerCloseIpcHandlers(
    trustedWindow,
    deps.getMainWindow,
    deps.appState,
  );
  registerChatIpcHandlers(trustedWindow, deps.chatStore);
  registerMcpIpcHandlers(trustedWindow, deps.mcpServer, deps.toolBridge);
}
