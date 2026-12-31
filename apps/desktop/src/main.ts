import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  autoUpdater,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  protocol,
  safeStorage,
} from "electron";

import { appMetadata } from "./app-metadata";
import { AppearanceSetting } from "./main/appearance-setting";
import { AppUpdates } from "./main/app-updates";
import { AgentService } from "./main/agent-service";
import { AudioListeningService } from "./main/audio-listening-service";
import { DictationService } from "./main/dictation-service";
import { AnthropicSettingsService } from "./main/anthropic-settings-service";
import { ApiKeyCredentialStore } from "./main/api-key-credential-store";
import { ChatModelSelectionStore } from "./main/chat-model-selection-store";
import { ChatProviderService } from "./main/chat-provider-service";
import { ChatStore } from "./main/chat-store";
import { ComposerAccount, parseServerUrl } from "./main/composer-account";
import { ComposerCredits } from "./main/composer-credits";
import { AceMusicSettingsService } from "./main/ace-music-settings-service";
import { ElevenLabsSettingsService } from "./main/elevenlabs-settings-service";
import { FeedbackService } from "./main/feedback-service";
import { finishClosing } from "./main/finish-closing";
import { MacKeyStorage } from "./main/mac-key-storage";
import { PostHog } from "./main/posthog";
import { PendingChanges } from "./main/pending-changes";
import { restoreVersion } from "./main/restore-version";
import { GeminiSettingsService } from "./main/gemini-settings-service";
import { MusicProviderRegistry } from "./main/music-providers";
import { showUpdateStatus } from "./main/show-update-status";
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
import { setInterfaceSize, stepInterfaceSize } from "./main/interface-size";
import { registerIpcHandlers, type MainAppState } from "./main/ipc";
import { EditorMcpServer } from "./main/mcp/editor-mcp-server";
import { RendererEditorToolBridge } from "./main/mcp/renderer-tool-bridge";
import { NativeEngineService } from "./main/native-engine-service";
import { GeneratedLibrary } from "./main/generated-library";
import { SampleLibraryService } from "./main/sample-library-service";
import { SpliceCredentialStore } from "./main/splice/splice-oauth";
import { SpliceService } from "./main/splice/splice-service";
import { StemModelStore } from "./main/stem-model-store";
import { ProjectsFolder } from "./main/projects-folder";
import { Reports } from "./main/reports";
import { watchForCrashes, watchWindow } from "./main/watch-for-crashes";
import { ProjectService } from "./main/project-service";
import { configureMediaPermissions } from "./main/media-permission";
import { openRecentProject } from "./main/open-recent-project";
import { Welcome } from "./main/welcome";
import {
  IPC_CHANNELS,
  type MenuCommand,
} from "./shared/ipc";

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

let mainWindow: BrowserWindow | null = null;
/** Closing twice while changes are saved must not ask twice. */
let isClosingWithChanges = false;
let projectService: ProjectService | null = null;
let account: ComposerAccount | null = null;
let updates: AppUpdates | null = null;
let reports: Reports | null = null;
let nativeEngine: NativeEngineService | null = null;
let editorToolBridge: RendererEditorToolBridge | null = null;

const pendingChanges = new PendingChanges((requestId) =>
  mainWindow?.webContents.send(IPC_CHANNELS.requestAutosave, requestId),
);

const appState: MainAppState = {
  projectContentDirty: false,
  previewActive: false,
  previewActiveSuppressed: false,
  dirtyProjectGeneration: 0,
  dirtySequence: 0,
  forceClose: false,
  quitting: false,
  menuCanUndo: false,
  menuCanRedo: false,
};

function loadDevelopmentEnvironment(): void {
  if (app.isPackaged) return;
  const envPath = path.resolve(app.getAppPath(), "../../.env");
  if (!existsSync(envPath)) return;

  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]]) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
    process.env[match[1]] = value;
  }
}

function setDevelopmentDockIcon(): void {
  if (process.platform !== "darwin" || app.isPackaged) return;
  const icon = nativeImage.createFromPath(
    path.resolve(app.getAppPath(), `assets/${appMetadata.iconName}.png`),
  );
  if (!icon.isEmpty()) {
    app.dock?.setIcon(icon);
  }
}

function sendMenuCommand(command: MenuCommand): void {
  mainWindow?.webContents.send(IPC_CHANNELS.menuCommand, command);
}

function syncEditHistoryMenuState(): void {
  const menu = Menu.getApplicationMenu();
  const undoItem = menu?.getMenuItemById("edit-undo");
  const redoItem = menu?.getMenuItemById("edit-redo");
  const redoAltItem = menu?.getMenuItemById("edit-redo-alt");
  if (undoItem) undoItem.enabled = appState.menuCanUndo;
  if (redoItem) redoItem.enabled = appState.menuCanRedo;
  if (redoAltItem) redoAltItem.enabled = appState.menuCanRedo;
}

const VERSION_DATE = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "medium",
});

async function goBackToVersion(fileName: string): Promise<void> {
  if (!projectService) return;
  await restoreVersion({
    projectService,
    appState,
    pendingChanges,
    fileName,
    notifyVersionRestored: (version) =>
      mainWindow?.webContents.send(IPC_CHANNELS.versionRestored, version),
    dialogError,
  });
  // Going back can keep another version.
  await rebuildApplicationMenu();
}

async function rebuildApplicationMenu(): Promise<void> {
  const recent = (await projectService?.recent()) ?? [];
  const versions = (await projectService?.listVersions()) ?? [];
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              ...(CAN_UPDATE
                ? [
                    {
                      label: "Check for Updates…",
                      click: () => {
                        if (updates) void showUpdateStatus(updates, app.getVersion());
                      },
                    },
                  ]
                : []),
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CmdOrCtrl+,",
                click: () => sendMenuCommand("settings"),
              },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "New Project",
          accelerator: "CmdOrCtrl+N",
          click: () => sendMenuCommand("new"),
        },
        {
          label: "Open…",
          accelerator: "CmdOrCtrl+O",
          click: () => sendMenuCommand("open"),
        },
        {
          label: "Open Recent",
          submenu:
            recent.length > 0
              ? recent.map((item) => ({
                  label: item.name,
                  click: async () => {
                    if (!mainWindow || !projectService) return;
                    const opened = await openRecentProject({
                      mainWindow,
                      projectService,
                      appState,
                      pendingChanges,
                      filePath: item.filePath,
                      notifyPreviewDiscarded: (event) => {
                        mainWindow!.webContents.send(
                          IPC_CHANNELS.previewDiscardedByMain,
                          event,
                        );
                      },
                      notifyProjectOpened: (result) => {
                        mainWindow!.webContents.send(
                          IPC_CHANNELS.projectOpened,
                          result,
                        );
                      },
                      dialogError,
                    });
                    if (opened) {
                      await rebuildApplicationMenu();
                    }
                  },
                }))
              : [{ label: "No Recent Projects", enabled: false }],
        },
        { type: "separator" },
        {
          label: "Save",
          accelerator: "CmdOrCtrl+S",
          click: () => sendMenuCommand("save"),
        },
        {
          label: "Save As…",
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => sendMenuCommand("saveAs"),
        },
        {
          label: "Go Back to Version",
          submenu:
            versions.length > 0
              ? versions.map(({ fileName, mtimeMs }) => ({
                  label: VERSION_DATE.format(mtimeMs),
                  click: () => void goBackToVersion(fileName),
                }))
              : [{ label: "No Older Versions", enabled: false }],
        },
        ...(process.platform === "darwin"
          ? []
          : [
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CmdOrCtrl+," as const,
                click: () => sendMenuCommand("settings"),
              },
              { type: "separator" as const },
              { role: "quit" as const },
            ]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        {
          id: "edit-undo",
          label: "Undo",
          accelerator: "CmdOrCtrl+Z",
          enabled: appState.menuCanUndo,
          click: () => sendMenuCommand("undo"),
        },
        {
          id: "edit-redo",
          label: "Redo",
          accelerator:
            process.platform === "win32" ? "Ctrl+Y" : "CmdOrCtrl+Shift+Z",
          enabled: appState.menuCanRedo,
          click: () => sendMenuCommand("redo"),
        },
        ...(process.platform === "win32"
          ? [
              {
                id: "edit-redo-alt",
                label: "Redo",
                accelerator: "Ctrl+Shift+Z" as const,
                enabled: appState.menuCanRedo,
                visible: false,
                click: () => sendMenuCommand("redo"),
              },
            ]
          : []),
        { type: "separator" as const },
        { role: "cut" as const },
        { role: "copy" as const },
        { role: "paste" as const },
        { role: "selectAll" as const },
      ],
    },
    {
      label: "View",
      submenu: [
        // A reload drops unsaved changes, so it is only for development.
        ...(app.isPackaged ? [] : [{ role: "reload" as const }]),
        { role: "toggleDevTools" },
        { type: "separator" },
        {
          label: "Actual Size",
          accelerator: "CmdOrCtrl+0",
          click: () => mainWindow && setInterfaceSize(mainWindow.webContents, 100),
        },
        {
          label: "Zoom In",
          accelerator: "CmdOrCtrl+Plus",
          click: () => mainWindow && stepInterfaceSize(mainWindow.webContents, 1),
        },
        {
          label: "Zoom Out",
          accelerator: "CmdOrCtrl+-",
          click: () => mainWindow && stepInterfaceSize(mainWindow.webContents, -1),
        },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      role: "help",
      submenu: [
        {
          label: "Keyboard Shortcuts",
          accelerator: "CmdOrCtrl+/",
          click: () => sendMenuCommand("shortcuts"),
        },
        {
          label: "Welcome to Composer",
          click: () => sendMenuCommand("welcome"),
        },
        {
          label: "Send Feedback…",
          click: () => sendMenuCommand("feedback"),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function dialogError(title: string, detail: string): Promise<void> {
  if (!mainWindow) return;
  await dialog.showMessageBox(mainWindow, {
    type: "error",
    title,
    message: title,
    detail,
  });
}

function isDisposedFrameError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes("Render frame was disposed")
  );
}

async function lockVisualZoom(window: BrowserWindow | null): Promise<void> {
  if (!window || window.isDestroyed()) return;
  try {
    await window.webContents.setVisualZoomLevelLimits(1, 1);
  } catch (error) {
    if (window.isDestroyed() || isDisposedFrameError(error)) return;
    console.error(error);
  }
}

function sameDocumentUrl(left: string, right: string): boolean {
  try {
    const a = new URL(left);
    const b = new URL(right);
    const pathA = a.pathname.replace(/\/$/, "") || "/";
    const pathB = b.pathname.replace(/\/$/, "") || "/";
    return a.origin === b.origin && pathA === pathB && a.search === b.search;
  } catch {
    return left === right;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rendererChildCount(window: BrowserWindow): Promise<number> {
  try {
    const count = await window.webContents.executeJavaScript(
      `document.getElementById("root")?.childElementCount ?? 0`,
    );
    return typeof count === "number" ? count : 0;
  } catch (error) {
    if (!isDisposedFrameError(error)) console.error(error);
    return 0;
  }
}

// Vite can finish the HTML load before the renderer module runs, which leaves
// a white window. Reload a couple of times in dev, then show whatever landed.
async function revealDevRenderer(window: BrowserWindow): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (window.isDestroyed()) return;
    await wait(400);
    if (window.isDestroyed()) return;
    if ((await rendererChildCount(window)) > 0) {
      window.show();
      return;
    }
    if (attempt === 2) {
      window.show();
      return;
    }
    const loaded = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 5000);
      window.webContents.once("did-finish-load", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    window.webContents.reload();
    await loaded;
  }
}

/**
 * Twice the distance from the window's top edge to the middle of the renderer's
 * top bar, which puts the macOS window buttons level with the controls in it.
 * The bar's left padding in globals.css is a share of this height.
 */
const MAC_WINDOW_CONTROLS_HEIGHT = 42;

/**
 * Puts the same space left of the macOS window buttons as above and below them.
 * Setting x turns off Electron's own centering, so y has to center them again.
 * Their frames are 14 px high since macOS 26 and were 16 px before.
 */
function macWindowControlsPosition(): Electron.Point {
  const buttonHeight = Number.parseInt(process.getSystemVersion(), 10) >= 26 ? 14 : 16;
  return { x: 14, y: (MAC_WINDOW_CONTROLS_HEIGHT - buttonHeight) / 2 };
}

async function closeWithChanges(service: ProjectService): Promise<void> {
  if (isClosingWithChanges) return;
  isClosingWithChanges = true;
  try {
    if (await pendingChanges.save()) {
      if (mainWindow) finishClosing(mainWindow, appState);
      return;
    }
    if (!mainWindow) return;
    const choice = await service.promptClose(mainWindow);
    if (choice === "discard") {
      await service.discardChanges().catch(console.error);
      if (mainWindow) finishClosing(mainWindow, appState);
    } else if (choice === "save") {
      mainWindow?.webContents.send(IPC_CHANNELS.requestSaveBeforeClose);
    } else {
      appState.quitting = false;
    }
  } finally {
    isClosingWithChanges = false;
  }
}

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    title: appMetadata.productName,
    show: false,
    // On macOS the renderer's top bar is also the title bar.
    ...(process.platform === "darwin" && {
      titleBarStyle: "hidden",
      titleBarOverlay: { height: MAC_WINDOW_CONTROLS_HEIGHT },
      trafficLightPosition: macWindowControlsPosition(),
    }),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    if (!MAIN_WINDOW_VITE_DEV_SERVER_URL) mainWindow?.show();
  });
  // A new or reloaded page knows nothing of the engine that the last one started.
  mainWindow.webContents.on("did-navigate", () => nativeEngine?.stop());
  mainWindow.webContents.on("destroyed", () => nativeEngine?.stop());
  mainWindow.webContents.on("did-finish-load", () => {
    void lockVisualZoom(mainWindow);
  });
  mainWindow.webContents.once("did-finish-load", () => {
    if (MAIN_WINDOW_VITE_DEV_SERVER_URL && mainWindow) {
      void revealDevRenderer(mainWindow);
    }
  });
  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
      // -3 is ERR_ABORTED, which fires when will-navigate cancels a load.
      if (!isMainFrame || errorCode === -3) return;
      console.error(
        `Composer window failed to load (${errorCode}): ${errorDescription}`,
      );
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
    },
  );
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const allowedUrl =
      MAIN_WINDOW_VITE_DEV_SERVER_URL ??
      pathToFileURL(
        path.join(
          __dirname,
          `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`,
        ),
      ).toString();
    if (!sameDocumentUrl(url, allowedUrl)) event.preventDefault();
  });

  // did-fail-load above reports a failed load.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }

  configureMediaPermissions(mainWindow);
  if (reports) watchWindow(mainWindow, reports);

  mainWindow.webContents.once("did-finish-load", () => {
    if (process.env.COMPOSER_DESKTOP_SMOKE !== "1" || !mainWindow) return;
    void mainWindow.webContents
      .executeJavaScript(
        `typeof process === "undefined" &&
         typeof require === "undefined" &&
         typeof window.composer?.files?.importAudio === "function" &&
         !("ipcRenderer" in window.composer)`,
      )
      .then((secureBoundary: unknown) => {
        if (secureBoundary !== true) {
          console.error("COMPOSER_DESKTOP_SMOKE_SECURITY_FAILED");
          appState.forceClose = true;
          app.exit(1);
          return;
        }
        console.log("COMPOSER_DESKTOP_SMOKE_OK");
        appState.forceClose = true;
        app.quit();
      });
  });

  mainWindow.on("close", (event) => {
    if (appState.forceClose || !mainWindow || !projectService) return;
    if (appState.previewActive) {
      event.preventDefault();
      appState.quitting = false;
      void projectService.promptPreviewClose(mainWindow);
      return;
    }
    if (!appState.projectContentDirty) return;
    event.preventDefault();
    void closeWithChanges(projectService);
  });

  mainWindow.on("closed", () => {
    editorToolBridge?.setReady(false);
    mainWindow = null;
    appState.forceClose = false;
  });
};

app.setName(appMetadata.productName);
app.setAboutPanelOptions({
  copyright: appMetadata.copyright,
  credits: appMetadata.credits,
});

/** The browser opens a composer:// link once someone has signed in there. */
async function finishSignIn(link: string): Promise<void> {
  try {
    if (!(await account?.finishSignIn(link))) return;
    reports?.count("app sign-in finished", {});
    mainWindow?.show();
    app.focus({ steal: true });
  } catch (error) {
    console.error("Sign-in failed:", error);
    await dialogError(
      "Composer couldn’t sign you in",
      "Check your connection, then sign in again in Settings.",
    );
  }
}

let isReopening = false;

async function reopenWindow(): Promise<void> {
  if (!projectService || isReopening || BrowserWindow.getAllWindows().length > 0) return;
  isReopening = true;
  try {
    await projectService.startNew();
    createWindow();
    await rebuildApplicationMenu();
  } catch (error) {
    console.error("Composer could not open its window again:", error);
  } finally {
    isReopening = false;
  }
}

/** Only the app that people download reports, and a development build that was told where to. */
function shouldReport(): boolean {
  if (process.env.COMPOSER_DESKTOP_SMOKE === "1") return false;
  return app.isPackaged ? process.env.COMPOSER_RELEASE === "1" : Boolean(process.env.COMPOSER_POSTHOG_URL);
}

async function start(): Promise<void> {
  loadDevelopmentEnvironment();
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
  nativeEngine = new NativeEngineService({
    userDataDirectory: app.getPath("userData"),
    enginePath: app.isPackaged
      ? path.join(process.resourcesPath, "composer-engine")
      : path.resolve(app.getAppPath(), "../../packages/engine/build/composer-engine"),
    output: process.env.COMPOSER_ENGINE_OUTPUT,
  });
  const projectsFolder = new ProjectsFolder(
    app.getPath("userData"),
    // The same for every build: songs are the person's files, not the app's.
    path.join(app.getPath("music"), "Composer"),
  );
  projectService = new ProjectService(app.getPath("userData"), projectsFolder);
  const sampleLibrary = new SampleLibraryService(app.getPath("userData"));
  const keyStorage =
    process.platform === "darwin"
      ? new MacKeyStorage(appMetadata.productName, safeStorage)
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
  const generatedLibrary = new GeneratedLibrary(projectsFolder, () => {
    mainWindow?.webContents.send(IPC_CHANNELS.libraryGeneratedChanged);
  });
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
  const anthropicSettingsService = new AnthropicSettingsService(
    new ApiKeyCredentialStore(
      app.getPath("userData"),
      keyStorage,
      "anthropic-credentials.json",
      "Claude",
    ),
  );
  account = new ComposerAccount({
    serverUrl: parseServerUrl(process.env.COMPOSER_SERVER_URL),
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
  const onSpend: ReportSpend = (spend) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send(IPC_CHANNELS.aiSpend, spend);
  };
  const credits = new ComposerCredits({
    account,
    selection: new ProviderSelectionStore(
      path.join(app.getPath("userData"), "ai-payment.json"),
      aiPaymentSchema,
    ),
    onChange: (status) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.webContents.send(IPC_CHANNELS.creditsChanged, status);
    },
    onRanOut: () => count("credits ran out", {}),
  });
  const musicProviders = new MusicProviderRegistry({
    onSpend,
    count,
    credits,
    elevenLabsSettings: settingsService,
    finetuneSelection: finetuneSelectionService,
    geminiSettings: geminiSettingsService,
    aceMusicSettings: aceMusicSettingsService,
    selection: new ProviderSelectionStore(
      path.join(app.getPath("userData"), "music-provider-selection.json"),
      musicProviderIdSchema,
    ),
  });
  const chatProvider = new ChatProviderService({
    openAi: openAiSettingsService,
    gemini: geminiSettingsService,
    anthropic: anthropicSettingsService,
    selection: new ChatModelSelectionStore(
      path.join(app.getPath("userData"), "chat-provider-selection.json"),
    ),
    credits,
  });
  const agentService = new AgentService({
    chatProvider,
    credits,
    onSpend,
    count,
    getMusicProviders: () => musicProviders.getStatus(),
  });
  const chatStore = new ChatStore((task, generation) => projectService!.withProjectFolder(task, generation));
  const toolBridge = new RendererEditorToolBridge({
    getTarget: () => {
      if (!mainWindow || mainWindow.isDestroyed()) return null;
      return mainWindow.webContents;
    },
  });
  editorToolBridge = toolBridge;
  const mcpServer = new EditorMcpServer({
    callTool: (name, input) => toolBridge.call(name, input),
  });
  await mcpServer.start();
  await projectService.initialize();
  protocol.handle("composer-asset", (request) =>
    projectService!.getAssetResponse(request.url),
  );
  updates = new AppUpdates({
    currentVersion: app.getVersion(),
    updater: autoUpdater,
    restart: () => {
      appState.quitting = "update";
      app.quit();
    },
    openInBrowser,
    onChange: (status) => mainWindow?.webContents.send(IPC_CHANNELS.updatesChanged, status),
  });
  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    appState,
    account,
    updates,
    projectService,
    pendingChanges,
    projectsFolder,
    appearance,
    welcome: new Welcome(app.getPath("userData")),
    reports,
    nativeEngine,
    sampleLibrary,
    splice,
    generatedLibrary,
    stemModel: new StemModelStore(app.getPath("userData")),
    settings: settingsService,
    geminiSettings: geminiSettingsService,
    aceMusicSettings: aceMusicSettingsService,
    anthropicSettings: anthropicSettingsService,
    musicProviders,
    chatProvider,
    credits,
    audioListening: new AudioListeningService(geminiSettingsService, onSpend),
    dictation: new DictationService({
      chatProvider,
      openAi: openAiSettingsService,
      gemini: geminiSettingsService,
      credits,
      onSpend,
    }),
    feedback: new FeedbackService(postHog),
    openAiSettings: openAiSettingsService,
    finetuneService,
    finetuneSelection: finetuneSelectionService,
    agentService,
    chatStore,
    mcpServer,
    toolBridge,
    rebuildApplicationMenu,
    dialogError,
    syncEditHistoryMenuState,
  });
  createWindow();
  reports.countOpening();
  // Composer can stay open for days. Coming back to it counts for the day too.
  app.on("browser-window-focus", () => reports?.countOpening());
  await rebuildApplicationMenu();
  if (CAN_UPDATE) updates.start();
  app.on("before-quit", () => {
    appState.quitting ||= "quit";
  });
  // Not before-quit: the person can still cancel then, and Composer keeps running.
  app.on("will-quit", (event) => {
    if (appState.quitting === "update") {
      // The songs are saved and the windows closed. This quits again, for good.
      event.preventDefault();
      appState.quitting = "quit";
      autoUpdater.once("error", () => {
        appState.quitting = false;
        void reopenWindow();
      });
      autoUpdater.quitAndInstall();
      return;
    }
    void mcpServer.stop().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "unknown error";
      console.error(`Composer MCP server failed to stop: ${message}`);
    });
  });

  app.on("activate", () => void reopenWindow());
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
