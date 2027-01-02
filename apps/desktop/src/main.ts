import path from "node:path";
import {
  app,
  autoUpdater,
  dialog,
  nativeImage,
  powerMonitor,
  protocol,
  safeStorage,
} from "electron";

import { appMetadata } from "./app-metadata";
import { ApplicationMenu } from "./main/application-menu";
import { AppearanceSetting } from "./main/appearance-setting";
import { AppUpdates } from "./main/app-updates";
import { AgentService } from "./main/agent-service";
import { AudioListeningService } from "./main/audio-listening-service";
import { DictationService } from "./main/dictation-service";
import { AnthropicSettingsService } from "./main/anthropic-settings-service";
import { ApiKeyCredentialStore } from "./main/api-key-credential-store";
import { ChatModelSelectionStore } from "./main/chat-model-selection-store";
import { ChatProviderService } from "./main/chat-provider-service";
import { ChatSeal } from "./main/chat-seal";
import { ChatStore } from "./main/chat-store";
import { Closing } from "./main/closing";
import { ComposerAccount, parseServerUrl } from "./main/composer-account";
import { ComposerCredits } from "./main/composer-credits";
import { developmentPayment, developmentServer, loadEnvironmentFiles } from "./main/development";
import { createBrowserWindow, loadEditor } from "./main/create-browser-window";
import { AceMusicSettingsService } from "./main/ace-music-settings-service";
import { Codex } from "./main/codex/codex";
import { MurekaSettingsService } from "./main/mureka-settings-service";
import { ElevenLabsSettingsService } from "./main/elevenlabs-settings-service";
import { FeedbackService } from "./main/feedback-service";
import { fileErrorMessage } from "./main/file-error-message";
import { MacKeyStorage, memoryKeychain } from "./main/mac-key-storage";
import { PostHog } from "./main/posthog";
import { GeminiSettingsService } from "./main/gemini-settings-service";
import { MusicProviderRegistry } from "./main/music-providers";
import { showUpdateStatus } from "./main/show-update-status";
import { UpdateNews } from "./main/update-news";
import { openInBrowser } from "./main/open-in-browser";
import { OpenAiCredentialStore } from "./main/openai-credential-store";
import { OpenAiSettingsService } from "./main/openai-settings-service";
import { ProviderSelectionStore } from "./main/provider-selection-store";
import { MusicFinetuneSelectionService } from "./main/music-finetune-selection-service";
import { MusicFinetuneSelectionStore } from "./main/music-finetune-selection-store";
import { MusicFinetuneService } from "./main/music-finetune-service";
import { aiPaymentSchema } from "./shared/credits";
import { musicProviderIdSchema } from "./shared/music-provider-settings";
import type { ReportSpend } from "./shared/session-cost";
import { registerIpcHandlers } from "./main/ipc";
import { EditorMcpServer } from "./main/mcp/editor-mcp-server";
import { OtherAppsAccess } from "./main/mcp/other-apps-access";
import { OtherAppCalls } from "./main/mcp/user-approval";
import { callToolInOnlyWindow, createWindowToolCaller } from "./main/mcp/window-tool-caller";
import { NativeEngineService } from "./main/native-engine-service";
import { GeneratedLibrary } from "./main/generated-library";
import { SampleLibraryService } from "./main/sample-library-service";
import { SpliceCredentialStore } from "./main/splice/splice-oauth";
import { SpliceService } from "./main/splice/splice-service";
import { StemModelStore } from "./main/stem-model-store";
import { ProjectsFolder } from "./main/projects-folder";
import { Reports } from "./main/reports";
import { watchForCrashes, watchWindow } from "./main/watch-for-crashes";
import { OpenProjectFolders } from "./main/open-project-folders";
import { ProjectService } from "./main/project-service";
import { ProjectWindow, type ProjectServices } from "./main/project-window";
import { ProjectWindows } from "./main/project-windows";
import { RecentProjects } from "./main/recent-projects";
import { recoveryFolder, windowsToRecover } from "./main/recovery-folders";
import { configureMediaPermissions } from "./main/media-permission";
import { Welcome } from "./main/welcome";
import { assetHost } from "./shared/asset-host";
import { IPC_CHANNELS } from "./shared/ipc";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "composer-asset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

/**
 * Only a Mac download that our certificate signed can update itself. A copy that someone built has
 * no such signature. vite.main.config.ts fills this in at build time.
 */
const CAN_UPDATE = process.platform === "darwin" && process.env.COMPOSER_IS_SIGNED === "true";

/** As PostHog names them. */
const SYSTEM_NAMES: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "Mac OS X",
  win32: "Windows",
  linux: "Linux",
};

let account: ComposerAccount | null = null;
let reports: Reports | null = null;
let menu: ApplicationMenu | null = null;
let updates: AppUpdates | null = null;

const windows = new ProjectWindows(() => {
  menu?.syncHistory();
  void menu?.rebuild();
});
const closing = new Closing(
  () => windows.all,
  () => app.quit(),
  () => updates?.cancelRestart(),
);

function setDevelopmentDockIcon(): void {
  if (process.platform !== "darwin" || app.isPackaged) return;
  const icon = nativeImage.createFromPath(
    path.resolve(app.getAppPath(), `assets/${appMetadata.iconName}.png`),
  );
  if (!icon.isEmpty()) {
    app.dock?.setIcon(icon);
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** For a test of the packaged app, which ends as soon as its window has loaded. */
function checkSecurityOnly(window: ProjectWindow): void {
  window.webContents.once("did-finish-load", () => {
    void window.webContents
      .executeJavaScript(
        `typeof process === "undefined" &&
         typeof require === "undefined" &&
         typeof window.composer?.files?.importAudio === "function" &&
         !("ipcRenderer" in window.composer)`,
      )
      .then((secureBoundary: unknown) => {
        window.state.forceClose = true;
        if (secureBoundary !== true) {
          console.error("COMPOSER_DESKTOP_SMOKE_SECURITY_FAILED");
          app.exit(1);
          return;
        }
        console.log("COMPOSER_DESKTOP_SMOKE_OK");
        app.quit();
      });
  });
}

/** Ties the window's song to the window itself, from its first page to its end. */
function followWindow(window: ProjectWindow): void {
  const { browserWindow, webContents, services, state } = window;
  // A new or reloaded page knows nothing of the engine that the last one started.
  webContents.on("did-navigate", () => services.nativeEngine.stop());
  webContents.on("destroyed", () => services.nativeEngine.stop());
  browserWindow.on("close", (event) => closing.handleClose(event, window));
  browserWindow.on("closed", () => {
    window.toolBridge.setReady(false);
    services.agentService.abortAll();
    const hasLostChanges = state.projectContentDirty && !state.forceClose;
    services.projectService.close({ hasLostChanges }).catch(console.error);
  });
}

app.setName(appMetadata.productName);
app.setAboutPanelOptions({
  copyright: appMetadata.copyright,
  credits: appMetadata.credits,
});

/** The browser opens a composer:// link once someone has signed in there. */
async function finishSignIn(link: string): Promise<void> {
  try {
    const outcome = await account?.finishSignIn(link);
    if (!outcome || outcome === "ignored") return;
    if (outcome === "declined") windows.broadcast(IPC_CHANNELS.accountSignInDeclined);
    else reports?.count("app sign-in finished", {});
    windows.current?.show();
    app.focus({ steal: true });
  } catch (error) {
    console.error("Sign-in failed:", error);
    await windows.current?.showError(
      "Composer couldn’t sign you in",
      "Check your connection, then sign in again in Settings.",
    );
  }
}

/** Only the app that people download reports, and a development build that was told where to. */
function shouldReport(): boolean {
  if (process.env.COMPOSER_DESKTOP_SMOKE === "1") return false;
  return app.isPackaged ? process.env.COMPOSER_RELEASE === "1" : Boolean(process.env.COMPOSER_POSTHOG_URL);
}

async function start(): Promise<void> {
  if (!app.isPackaged) loadEnvironmentFiles(path.resolve(app.getAppPath(), "../.."));
  const postHog = new PostHog({
    appVersion: app.getVersion(),
    system: {
      name: SYSTEM_NAMES[process.platform] ?? process.platform,
      version: process.getSystemVersion(),
    },
    serverUrl: app.isPackaged ? undefined : process.env.COMPOSER_POSTHOG_URL,
  });
  reports = new Reports({
    userDataDirectory: app.getPath("userData"),
    capture: shouldReport() ? (...event) => postHog.capture(...event) : null,
  });
  await reports.restore();
  watchForCrashes(reports);
  const { count } = reports;
  setDevelopmentDockIcon();
  const appearance = new AppearanceSetting(app.getPath("userData"));
  await appearance.restore();
  const projectsFolder = new ProjectsFolder(
    app.getPath("userData"),
    // The same for every build: songs are the person's files, not the app's.
    path.join(app.getPath("music"), "Composer"),
  );
  const recentProjects = new RecentProjects(app.getPath("userData"));
  const chatSeal = new ChatSeal(app.getPath("userData"), () => recentProjects.folders());
  await chatSeal.load();
  const openProjectFolders = new OpenProjectFolders();
  const sampleLibrary = new SampleLibraryService(app.getPath("userData"));
  // Chromium's own switch. A test with its own home folder has no keychain, and macOS would ask about that.
  const isTest = process.env.COMPOSER_RELEASE !== "1" && app.commandLine.hasSwitch("use-mock-keychain");
  const keyStorage =
    process.platform === "darwin"
      ? new MacKeyStorage(appMetadata.productName, safeStorage, isTest ? memoryKeychain() : undefined)
      : safeStorage;
  const splice = new SpliceService({
    credentials: new SpliceCredentialStore(
      new ApiKeyCredentialStore(
        app.getPath("userData"),
        keyStorage,
        "splice-credentials.json",
        "Splice",
      ),
    ),
    openInBrowser,
    // A stand-in for Splice, to try this without an account.
    serverUrl: app.isPackaged ? undefined : process.env.COMPOSER_SPLICE_URL,
  });
  const generatedLibrary = new GeneratedLibrary(projectsFolder, () =>
    windows.broadcast(IPC_CHANNELS.libraryGeneratedChanged),
  );
  const credentialStore = new ApiKeyCredentialStore(
    app.getPath("userData"),
    keyStorage,
    "elevenlabs-credentials.json",
    "ElevenLabs",
  );
  const settingsService = new ElevenLabsSettingsService(credentialStore);
  const geminiSettingsService = new GeminiSettingsService(
    new ApiKeyCredentialStore(
      app.getPath("userData"),
      keyStorage,
      "gemini-credentials.json",
      "Gemini",
    ),
  );
  const aceMusicSettingsService = new AceMusicSettingsService(
    new ApiKeyCredentialStore(
      app.getPath("userData"),
      keyStorage,
      "ace-music-credentials.json",
      "ACE Music",
    ),
  );
  const murekaSettingsService = new MurekaSettingsService(
    new ApiKeyCredentialStore(
      app.getPath("userData"),
      keyStorage,
      "mureka-credentials.json",
      "Mureka",
    ),
  );
  const codex = new Codex({
    folder: path.join(app.getPath("userData"), "codex"),
    appVersion: app.getVersion(),
  });
  const anthropicSettingsService = new AnthropicSettingsService(
    new ApiKeyCredentialStore(
      app.getPath("userData"),
      keyStorage,
      "anthropic-credentials.json",
      "Claude",
    ),
  );
  account = new ComposerAccount({
    serverUrl: parseServerUrl(
      app.isPackaged
        ? process.env.COMPOSER_SERVER_URL
        : developmentServer(process.env.COMPOSER_SERVER_URL),
    ),
    store: new ApiKeyCredentialStore(
      app.getPath("userData"),
      keyStorage,
      "composer-account.json",
      "Composer",
    ),
    openInBrowser,
  });
  const openAiCredentialStore = new OpenAiCredentialStore(
    app.getPath("userData"),
    keyStorage,
  );
  const openAiSettingsService = new OpenAiSettingsService(openAiCredentialStore);
  const finetuneSelectionStore = new MusicFinetuneSelectionStore(
    app.getPath("userData"),
  );
  const finetuneService = new MusicFinetuneService(settingsService);
  const finetuneSelectionService = new MusicFinetuneSelectionService(
    finetuneSelectionStore,
    finetuneService,
  );
  const credits = new ComposerCredits({
    account,
    selection: new ProviderSelectionStore(
      path.join(app.getPath("userData"), "ai-payment.json"),
      aiPaymentSchema,
    ),
    defaultPayment: app.isPackaged ? "credits" : developmentPayment(),
    onChange: (status) => windows.broadcast(IPC_CHANNELS.creditsChanged, status),
    onRanOut: () => count("credits ran out", {}),
  });
  const musicProviderSelection = new ProviderSelectionStore(
    path.join(app.getPath("userData"), "music-provider-selection.json"),
    musicProviderIdSchema,
  );
  const chatProvider = new ChatProviderService({
    openAi: openAiSettingsService,
    gemini: geminiSettingsService,
    anthropic: anthropicSettingsService,
    codex,
    selection: new ChatModelSelectionStore(
      path.join(app.getPath("userData"), "chat-provider-selection.json"),
    ),
    credits,
  });

  /** `onSpend` counts towards the song in the window, which keeps what it has cost. */
  const createServices = (
    windowNumber: number,
    showWindow: () => void,
    onSpend: ReportSpend,
  ): ProjectServices => {
    const userDataDirectory = app.getPath("userData");
    const projectService = new ProjectService(userDataDirectory, projectsFolder, {
      recoveryDirectory: recoveryFolder(userDataDirectory, windowNumber),
      recentProjects,
      openFolder: openProjectFolders.forWindow(showWindow),
      assetHost: assetHost(windowNumber),
    });
    const musicProviders = new MusicProviderRegistry({
      onSpend,
      count,
      credits,
      elevenLabsSettings: settingsService,
      finetuneSelection: finetuneSelectionService,
      geminiSettings: geminiSettingsService,
      aceMusicSettings: aceMusicSettingsService,
      murekaSettings: murekaSettingsService,
      codex,
      selection: musicProviderSelection,
    });
    return {
      projectService,
      musicProviders,
      chatStore: new ChatStore(
        (task, generation) => projectService.withProjectFolder(task, generation),
        chatSeal,
      ),
      nativeEngine: new NativeEngineService({
        userDataDirectory,
        enginePath: app.isPackaged
          ? path.join(process.resourcesPath, "composer-engine")
          : path.resolve(app.getAppPath(), "../../packages/engine/build/composer-engine"),
        output: process.env.COMPOSER_ENGINE_OUTPUT,
      }),
      agentService: new AgentService({
        chatProvider,
        credits,
        onSpend,
        count,
        getMusicProviders: () => musicProviders.getStatus(),
      }),
      audioListening: new AudioListeningService(geminiSettingsService, codex, onSpend),
      dictation: new DictationService({
        chatProvider,
        openAi: openAiSettingsService,
        gemini: geminiSettingsService,
        codex,
        credits,
        onSpend,
      }),
    };
  };

  const openWindow = async (
    windowNumber = windows.freeNumber(),
    { isFirst = false } = {},
  ): Promise<void> => {
    const browserWindow = createBrowserWindow(windows.current?.browserWindow ?? null);
    const window: ProjectWindow = new ProjectWindow(
      windowNumber,
      browserWindow,
      createServices(
        windowNumber,
        () => window.show(),
        (spend) => window.send(IPC_CHANNELS.aiSpend, spend),
      ),
    );
    windows.add(window);
    followWindow(window);
    if (reports) watchWindow(browserWindow, reports);
    if (process.env.COMPOSER_DESKTOP_SMOKE === "1") checkSecurityOnly(window);
    try {
      await window.services.projectService.initialize({ isFirst });
    } catch (error) {
      browserWindow.destroy();
      throw error;
    }
    loadEditor(browserWindow, windowNumber);
  };
  const openAnotherWindow = () => {
    openWindow().catch((error: unknown) => {
      console.error("Composer could not open a window:", error);
      dialog.showErrorBox(
        "Composer couldn’t open a window",
        fileErrorMessage(error, "save") ?? "Something went wrong. Try again, or restart Composer.",
      );
    });
  };

  // One for all apps, so that connecting again doesn't start the limit on paid calls over.
  const otherAppCalls = new OtherAppCalls(async ({ message, detail, yes }) => {
    const browserWindow = windows.current?.browserWindow;
    if (!browserWindow || browserWindow.isDestroyed()) return false;
    // The user is likely in the other app. Taking the keyboard from it could answer by accident.
    if (process.platform === "darwin") app.dock?.bounce("critical");
    else browserWindow.flashFrame(true);
    const { response } = await dialog.showMessageBox(browserWindow, {
      type: "question",
      message,
      detail,
      buttons: ["Don’t Allow", yes],
      defaultId: 0,
      cancelId: 0,
    });
    return response === 1;
  });
  const mcpServer = new EditorMcpServer({
    appVersion: app.getVersion(),
    connect: () => otherAppCalls.guard(createWindowToolCaller(windows)),
    callTool: otherAppCalls.guard({ callTool: callToolInOnlyWindow(windows) }).callTool,
  });
  const otherApps = new OtherAppsAccess(app.getPath("userData"), mcpServer);
  await otherApps.restore();
  protocol.handle("composer-asset", (request) => {
    const { host } = new URL(request.url);
    const owner = windows.all.find(({ number }) => assetHost(number) === host);
    return (
      owner?.services.projectService.getAssetResponse(request.url) ??
      new Response("Not found", { status: 404 })
    );
  });
  configureMediaPermissions((webContents) => windows.find(webContents) !== null);
  const appUpdates = new AppUpdates({
    currentVersion: app.getVersion(),
    updater: autoUpdater,
    powerMonitor,
    restart: () => {
      closing.quitting = "update";
      app.quit();
    },
    moveToApplications: () => {
      closing.quitting = "move";
      app.quit();
    },
    openInBrowser,
    onChange: (status) => windows.broadcast(IPC_CHANNELS.updatesChanged, status),
    onFailure: (error) => void reports?.reportError(error, "update", "node", true),
  });
  updates = appUpdates;
  const welcome = new Welcome(app.getPath("userData"));
  const updateNews = new UpdateNews(app.getPath("userData"), app.getVersion());
  await updateNews.restore({ isWelcomeDue: await welcome.isDue() });
  menu = new ApplicationMenu({
    windows,
    recentProjects,
    openWindow: openAnotherWindow,
    checkForUpdates: CAN_UPDATE ? () => void showUpdateStatus(appUpdates, app.getVersion()) : undefined,
  });
  const { rebuild: rebuildApplicationMenu } = menu;
  registerIpcHandlers({
    windows,
    account,
    updates: appUpdates,
    updateNews,
    projectsFolder,
    appearance,
    welcome,
    reports,
    sampleLibrary,
    splice,
    generatedLibrary,
    stemModel: new StemModelStore(app.getPath("userData")),
    settings: settingsService,
    geminiSettings: geminiSettingsService,
    aceMusicSettings: aceMusicSettingsService,
    murekaSettings: murekaSettingsService,
    codex,
    anthropicSettings: anthropicSettingsService,
    chatProvider,
    credits,
    feedback: new FeedbackService(postHog),
    openAiSettings: openAiSettingsService,
    finetuneService,
    finetuneSelection: finetuneSelectionService,
    otherApps,
    rebuildApplicationMenu,
    syncEditHistoryMenuState: () => menu?.syncHistory(),
  });
  // Every song that a crash left behind comes back in a window of its own.
  const [firstNumber = 1, ...otherNumbers] = await windowsToRecover(app.getPath("userData"));
  await openWindow(firstNumber, { isFirst: true });
  await Promise.all(otherNumbers.map((number) => openWindow(number)));
  reports.countOpening();
  // Composer can stay open for days. Coming back to it counts for the day too.
  app.on("browser-window-focus", () => reports?.countOpening());
  await rebuildApplicationMenu();
  if (CAN_UPDATE) appUpdates.start();
  app.on("before-quit", (event) => closing.handleBeforeQuit(event));
  // Not before-quit: the person can still cancel then, and Composer keeps running.
  app.on("will-quit", (event) => {
    if (closing.quitting === "update") {
      // The songs are saved and the windows closed. This quits again, for good.
      event.preventDefault();
      closing.quitting = "quit";
      autoUpdater.once("error", () => {
        closing.quitting = false;
        appUpdates.cancelRestart();
        openAnotherWindow();
      });
      autoUpdater.quitAndInstall();
      return;
    }
    if (closing.quitting === "move") {
      event.preventDefault();
      closing.quitting = "quit";
      // Electron ignores the quit that the move ends with while this one is still going on.
      setImmediate(() => void moveToApplications());
      return;
    }
    void codex.stop();
    void mcpServer.stop().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "unknown error";
      console.error(`Composer MCP server failed to stop: ${message}`);
    });
  });

  /** The songs are saved and the windows closed. If it works, Composer quits and opens again there. */
  async function moveToApplications(): Promise<void> {
    try {
      // Electron also says yes when Composer is in a folder with that name on a read-only disk.
      if (!app.isInApplicationsFolder() && app.moveToApplicationsFolder()) return;
      throw new Error("The move was cancelled, or has nowhere to go.");
    } catch (error) {
      console.error("Composer could not move itself:", error);
      closing.quitting = false;
      await openWindow();
      await windows.current?.showError(
        "Composer couldn’t move",
        "Quit Composer, then drag it to your Applications folder in Finder and open it there.",
      );
    }
  }

  app.on("activate", () => {
    if (windows.all.length === 0) openAnotherWindow();
  });
}

app.on("open-url", (event, link) => {
  event.preventDefault();
  void finishSignIn(link);
});

app.whenReady().then(start).catch(async (error: unknown) => {
  console.error("Composer failed to start:", error);
  // The message below stops everything else until it is closed, and then Composer ends.
  await Promise.race([reports?.reportError(error, "start"), wait(3000)]);
  dialog.showErrorBox(
    "Composer couldn’t start",
    error instanceof Error ? error.message : String(error),
  );
  app.exit(1);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
