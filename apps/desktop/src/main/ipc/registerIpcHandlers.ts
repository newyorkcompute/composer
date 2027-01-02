import { createTrustedWindow } from "./trusted-window";
import { registerAccountIpcHandlers } from "./registerAccountIpcHandlers";
import { registerAgentIpcHandlers } from "./registerAgentIpcHandlers";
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
import { registerSongsIpcHandlers } from "./registerSongsIpcHandlers";
import { registerSpliceIpcHandlers } from "./registerSpliceIpcHandlers";
import { registerUpdateIpcHandlers } from "./registerUpdateIpcHandlers";
import type { RegisterIpcHandlersDeps } from "./types";

export function registerIpcHandlers(deps: RegisterIpcHandlersDeps): void {
  const trustedWindow = createTrustedWindow(deps.windows);

  registerAccountIpcHandlers(trustedWindow, deps.windows, deps.account, deps.reports.count);
  registerAgentIpcHandlers(trustedWindow);
  registerDictationIpcHandlers(trustedWindow, deps.reports.count);
  registerFeedbackIpcHandlers(trustedWindow, deps.feedback);
  registerMusicIpcHandlers(trustedWindow, deps.generatedLibrary, deps.stemModel);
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
    deps.murekaSettings,
    deps.codex,
    deps.anthropicSettings,
    deps.chatProvider,
    deps.projectsFolder,
    deps.appearance,
    deps.welcome,
  );
  registerCreditsIpcHandlers(trustedWindow, deps.credits);
  registerSongsIpcHandlers(trustedWindow, deps.credits);
  registerNativeEngineIpcHandlers(trustedWindow, deps.reports);
  registerReportsIpcHandlers(trustedWindow, deps.reports);
  registerProjectIpcHandlers(
    trustedWindow,
    deps.rebuildApplicationMenu,
    deps.syncEditHistoryMenuState,
  );
  registerImportExportIpcHandlers(trustedWindow, deps.reports.count);
  registerSampleLibraryIpcHandlers(
    trustedWindow,
    deps.sampleLibrary,
    deps.generatedLibrary,
    deps.reports.count,
  );
  registerSpliceIpcHandlers(trustedWindow, deps.splice, deps.reports.count);
  registerCloseIpcHandlers(trustedWindow);
  registerChatIpcHandlers(trustedWindow);
  registerUpdateIpcHandlers(trustedWindow, deps.updates, deps.updateNews);
  registerMcpIpcHandlers(trustedWindow, deps.otherApps);
}
