import { createTrustedWindow } from "./trusted-window";
import { registerAccountIpcHandlers } from "./registerAccountIpcHandlers";
import { registerAgentIpcHandlers } from "./registerAgentIpcHandlers";
import { registerChatGptIpcHandlers } from "./registerChatGptIpcHandlers";
import { registerChatIpcHandlers } from "./registerChatIpcHandlers";
import { registerCloseIpcHandlers } from "./registerCloseIpcHandlers";
import { registerCreditsIpcHandlers } from "./registerCreditsIpcHandlers";
import { registerDictationIpcHandlers } from "./registerDictationIpcHandlers";
import { registerFeedbackIpcHandlers } from "./registerFeedbackIpcHandlers";
import { registerImportExportIpcHandlers } from "./registerImportExportIpcHandlers";
import { registerMusicFinetuneIpcHandlers } from "./registerMusicFinetuneIpcHandlers";
import { registerMcpIpcHandlers } from "./registerMcpIpcHandlers";
import { registerMusicIpcHandlers } from "./registerMusicIpcHandlers";
import { registerNativeEngineIpcHandlers } from "./registerNativeEngineIpcHandlers";
import { registerProjectIpcHandlers } from "./registerProjectIpcHandlers";
import { registerReportsIpcHandlers } from "./registerReportsIpcHandlers";
import { registerSampleLibraryIpcHandlers } from "./registerSampleLibraryIpcHandlers";
import { registerSettingsIpcHandlers } from "./registerSettingsIpcHandlers";
import { registerSpliceIpcHandlers } from "./registerSpliceIpcHandlers";
import { registerUpdateIpcHandlers } from "./registerUpdateIpcHandlers";
import type { RegisterIpcHandlersDeps } from "./types";

export function registerIpcHandlers(deps: RegisterIpcHandlersDeps): void {
  const trustedWindow = createTrustedWindow(deps.getMainWindow);

  registerAccountIpcHandlers(trustedWindow, deps.getMainWindow, deps.account, deps.reports.count);
  registerChatGptIpcHandlers(
    trustedWindow,
    deps.getMainWindow,
    deps.chatGpt,
    deps.chatProvider,
  );
  registerAgentIpcHandlers(trustedWindow, deps.agentService);
  registerDictationIpcHandlers(trustedWindow, deps.dictation, deps.reports.count);
  registerFeedbackIpcHandlers(trustedWindow, deps.feedback);
  registerMusicIpcHandlers(
    trustedWindow,
    deps.projectService,
    deps.musicProviders,
    deps.audioListening,
    deps.generatedLibrary,
    deps.stemModel,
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
    deps.aceMusicSettings,
    deps.anthropicSettings,
    deps.musicProviders,
    deps.chatProvider,
    deps.projectsFolder,
    deps.appearance,
    deps.welcome,
  );
  registerCreditsIpcHandlers(trustedWindow, deps.credits);
  registerNativeEngineIpcHandlers(trustedWindow, deps.nativeEngine, deps.reports);
  registerReportsIpcHandlers(trustedWindow, deps.reports);
  registerProjectIpcHandlers(
    trustedWindow,
    deps.projectService,
    deps.appState,
    deps.rebuildApplicationMenu,
    deps.dialogError,
    deps.syncEditHistoryMenuState,
  );
  registerImportExportIpcHandlers(trustedWindow, deps.projectService, deps.reports.count);
  registerSampleLibraryIpcHandlers(
    trustedWindow,
    deps.sampleLibrary,
    deps.generatedLibrary,
    deps.projectService,
    deps.reports.count,
  );
  registerSpliceIpcHandlers(trustedWindow, deps.splice, deps.projectService, deps.reports.count);
  registerCloseIpcHandlers(
    trustedWindow,
    deps.getMainWindow,
    deps.appState,
    deps.pendingChanges,
  );
  registerChatIpcHandlers(trustedWindow, deps.chatStore);
  registerUpdateIpcHandlers(trustedWindow, deps.updates);
  registerMcpIpcHandlers(trustedWindow, deps.mcpServer, deps.toolBridge);
}
