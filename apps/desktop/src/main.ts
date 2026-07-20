import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  protocol,
  safeStorage,
  type IpcMainInvokeEvent,
} from "electron";
import started from "electron-squirrel-startup";

import { appMetadata } from "./app-metadata";
import { AgentService } from "./main/agent-service";
import { ChatStore, storedChatSchema } from "./main/chat-store";
import { ElevenLabsCredentialStore } from "./main/elevenlabs-credential-store";
import { ElevenLabsSettingsService } from "./main/elevenlabs-settings-service";
import { draftCompositionPlan, generateMusic } from "./main/music-service";
import { handlePlannerPlan } from "./main/planner-handler";
import { ProjectService } from "./main/project-service";
import { parseAgentStreamRequest } from "./shared/agent-chat";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
} from "./shared/music-generation-schema";
import { projectSchema } from "./shared/project-file";
import {
  assertExportStemBatch,
  assertExportWavSize,
  assertImportFileSize,
} from "./shared/import-limits";
import {
  IPC_CHANNELS,
  type EditHistoryState,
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

if (started) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let projectService: ProjectService | null = null;
let projectDirty = false;
let forceClose = false;
let menuCanUndo = false;
let menuCanRedo = false;

function toUint8Array(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

function parseImportContext(context: unknown): number {
  if (
    typeof context !== "object" ||
    context === null ||
    typeof (context as { projectGeneration?: unknown }).projectGeneration !==
      "number" ||
    !Number.isInteger(
      (context as { projectGeneration: number }).projectGeneration,
    )
  ) {
    throw new Error("Invalid import context.");
  }
  return (context as { projectGeneration: number }).projectGeneration;
}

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
    path.resolve(app.getAppPath(), "assets/Composer.png"),
  );
  if (!icon.isEmpty()) {
    app.dock?.setIcon(icon);
  }
}

function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error("Rejected IPC from an untrusted renderer.");
  }
  return mainWindow;
}

function sendMenuCommand(command: MenuCommand): void {
  mainWindow?.webContents.send(IPC_CHANNELS.menuCommand, command);
}

function syncEditHistoryMenuState(): void {
  const menu = Menu.getApplicationMenu();
  const undoItem = menu?.getMenuItemById("edit-undo");
  const redoItem = menu?.getMenuItemById("edit-redo");
  const redoAltItem = menu?.getMenuItemById("edit-redo-alt");
  if (undoItem) undoItem.enabled = menuCanUndo;
  if (redoItem) redoItem.enabled = menuCanRedo;
  if (redoAltItem) redoAltItem.enabled = menuCanRedo;
}

function parseEditHistoryState(input: unknown): EditHistoryState {
  if (
    typeof input !== "object" ||
    input === null ||
    typeof (input as { canUndo?: unknown }).canUndo !== "boolean" ||
    typeof (input as { canRedo?: unknown }).canRedo !== "boolean"
  ) {
    throw new Error("Invalid edit history state.");
  }
  return {
    canUndo: (input as EditHistoryState).canUndo,
    canRedo: (input as EditHistoryState).canRedo,
  };
}

async function rebuildApplicationMenu(): Promise<void> {
  const recent = (await projectService?.recent()) ?? [];
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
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
                    if (
                      projectDirty &&
                      !(await projectService.confirmDiscard(mainWindow))
                    ) {
                      return;
                    }
                    try {
                      const opened = await projectService.openPath(item.filePath);
                      projectDirty = false;
                      mainWindow.webContents.send(
                        IPC_CHANNELS.projectOpened,
                        opened,
                      );
                      await rebuildApplicationMenu();
                    } catch (error) {
                      await dialogError(
                        "Could not open project",
                        error instanceof Error ? error.message : "Unknown error",
                      );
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
          enabled: menuCanUndo,
          click: () => sendMenuCommand("undo"),
        },
        {
          id: "edit-redo",
          label: "Redo",
          accelerator:
            process.platform === "win32" ? "Ctrl+Y" : "CmdOrCtrl+Shift+Z",
          enabled: menuCanRedo,
          click: () => sendMenuCommand("redo"),
        },
        ...(process.platform === "win32"
          ? [
              {
                id: "edit-redo-alt",
                label: "Redo",
                accelerator: "Ctrl+Shift+Z" as const,
                enabled: menuCanRedo,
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
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function dialogError(title: string, detail: string): Promise<void> {
  if (!mainWindow) return;
  const { dialog } = await import("electron");
  await dialog.showMessageBox(mainWindow, {
    type: "error",
    title,
    message: title,
    detail,
  });
}

function registerIpcHandlers(
  service: ProjectService,
  settings: ElevenLabsSettingsService,
  agentService: AgentService,
  chatStore: ChatStore,
): void {
  ipcMain.handle(IPC_CHANNELS.plannerPlan, async (event, input: unknown) => {
    trustedWindow(event);
    return handlePlannerPlan(input, { isPackaged: app.isPackaged });
  });

  ipcMain.handle(IPC_CHANNELS.agentStream, async (event, input: unknown) => {
    const window = trustedWindow(event);
    const request = parseAgentStreamRequest(input);
    await agentService.stream(request, {
      send: (envelope) => {
        if (window.isDestroyed()) return;
        window.webContents.send(IPC_CHANNELS.agentChunk, envelope);
      },
    });
  });
  ipcMain.handle(IPC_CHANNELS.agentAbort, (event, requestId: unknown) => {
    trustedWindow(event);
    if (typeof requestId !== "string" || requestId.length === 0) {
      throw new Error("Invalid agent abort request.");
    }
    agentService.abort(requestId);
  });
  ipcMain.handle(IPC_CHANNELS.agentStatus, (event) => {
    trustedWindow(event);
    return { configured: agentService.isConfigured() };
  });

  ipcMain.handle(IPC_CHANNELS.musicGenerate, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicGenerationRequestSchema.parse(input);
    const apiKey = await settings.resolveApiKey();
    const audio = await generateMusic(request, {
      env: { ELEVENLABS_API_KEY: apiKey },
    });
    return service.importAudioFromBytes(
      `eleven-music-${Date.now()}.mp3`,
      audio,
      request.projectGeneration,
    );
  });

  ipcMain.handle(IPC_CHANNELS.musicPlan, async (event, input: unknown) => {
    trustedWindow(event);
    const request = musicPlanRequestSchema.parse(input);
    const apiKey = await settings.resolveApiKey();
    return draftCompositionPlan(request, {
      env: { ELEVENLABS_API_KEY: apiKey },
    });
  });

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

  ipcMain.handle(IPC_CHANNELS.projectOpen, async (event) => {
    try {
      const result = await service.open(trustedWindow(event));
      if (result) {
        projectDirty = false;
        await rebuildApplicationMenu();
      }
      return result;
    } catch (error) {
      await dialogError(
        "Could not open project",
        error instanceof Error ? error.message : "The project is invalid.",
      );
      return null;
    }
  });
  ipcMain.handle(IPC_CHANNELS.projectSave, async (event, input: unknown) => {
    const project = projectSchema.parse(input);
    const result = await service.save(trustedWindow(event), project);
    if (result) {
      projectDirty = false;
      await rebuildApplicationMenu();
    }
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectSaveAs, async (event, input: unknown) => {
    const project = projectSchema.parse(input);
    const result = await service.saveAs(trustedWindow(event), project);
    if (result) {
      projectDirty = false;
      await rebuildApplicationMenu();
    }
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectStartNew, async (event) => {
    trustedWindow(event);
    const result = await service.startNew();
    projectDirty = false;
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.projectGetGeneration, (event) => {
    trustedWindow(event);
    return service.getGeneration();
  });
  ipcMain.handle(IPC_CHANNELS.projectAutosave, async (event, input: unknown) => {
    trustedWindow(event);
    await service.autosave(projectSchema.parse(input));
  });
  ipcMain.handle(IPC_CHANNELS.projectRecovery, async (event) => {
    return service.loadRecovery(trustedWindow(event));
  });
  ipcMain.handle(IPC_CHANNELS.projectSetDirty, (event, dirty: unknown) => {
    trustedWindow(event);
    if (typeof dirty !== "boolean") throw new Error("Invalid dirty state.");
    projectDirty = dirty;
  });
  ipcMain.handle(IPC_CHANNELS.menuSetHistoryState, (event, input: unknown) => {
    trustedWindow(event);
    const state = parseEditHistoryState(input);
    menuCanUndo = state.canUndo;
    menuCanRedo = state.canRedo;
    syncEditHistoryMenuState();
  });
  ipcMain.handle(IPC_CHANNELS.projectConfirmDiscard, (event) => {
    return service.confirmDiscard(trustedWindow(event));
  });
  ipcMain.handle(IPC_CHANNELS.importMidi, (event) => {
    return service.importMidi(trustedWindow(event));
  });
  ipcMain.handle(IPC_CHANNELS.importAudio, (event) => {
    return service.importAudio(trustedWindow(event));
  });
  ipcMain.handle(
    IPC_CHANNELS.importAudioData,
    (event, name: unknown, data: unknown, context: unknown) => {
      trustedWindow(event);
      if (typeof name !== "string" || name.length < 1 || name.length > 240) {
        throw new Error("Invalid audio import request.");
      }
      const bytes = toUint8Array(data);
      if (!bytes || bytes.byteLength === 0) {
        throw new Error("Invalid audio import request.");
      }
      assertImportFileSize(bytes.byteLength, name);
      const generation = parseImportContext(context);
      return service.importAudioFromBytes(name, bytes, generation);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.deleteStagedAsset,
    (event, assetPath: unknown, context: unknown) => {
      trustedWindow(event);
      if (typeof assetPath !== "string" || assetPath.length < 1) {
        throw new Error("Invalid staged asset cleanup request.");
      }
      const generation = parseImportContext(context);
      return service.deleteStagedAsset(assetPath, generation);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.exportMidi,
    (event, suggestedName: unknown, data: unknown) => {
      const window = trustedWindow(event);
      if (
        typeof suggestedName !== "string" ||
        suggestedName.length < 1 ||
        suggestedName.length > 240 ||
        !(data instanceof Uint8Array)
      ) {
        throw new Error("Invalid MIDI export request.");
      }
      return service.exportMidi(window, suggestedName, data);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.exportWav,
    (event, suggestedName: unknown, data: unknown) => {
      const window = trustedWindow(event);
      if (
        typeof suggestedName !== "string" ||
        suggestedName.length < 1 ||
        suggestedName.length > 240 ||
        !(data instanceof Uint8Array)
      ) {
        throw new Error("Invalid WAV export request.");
      }
      assertExportWavSize(data.byteLength);
      return service.exportWav(window, suggestedName, data);
    },
  );
  ipcMain.handle(IPC_CHANNELS.exportWavStems, (event, stems: unknown) => {
    const window = trustedWindow(event);
    if (!Array.isArray(stems) || stems.length === 0) {
      throw new Error("Invalid stem export request.");
    }
    for (const stem of stems) {
      if (
        typeof stem !== "object" ||
        stem === null ||
        typeof (stem as { fileName?: unknown }).fileName !== "string" ||
        (stem as { fileName: string }).fileName.length < 1 ||
        (stem as { fileName: string }).fileName.length > 240 ||
        !((stem as { data?: unknown }).data instanceof Uint8Array)
      ) {
        throw new Error("Invalid stem export request.");
      }
    }
    assertExportStemBatch(
      stems as { fileName: string; data: Uint8Array }[],
    );
    return service.exportWavStems(
      window,
      stems as { fileName: string; data: Uint8Array }[],
    );
  });
  ipcMain.handle(IPC_CHANNELS.closeResponse, (event, saved: unknown) => {
    trustedWindow(event);
    if (saved === true && mainWindow) {
      projectDirty = false;
      forceClose = true;
      mainWindow.close();
    }
  });
  ipcMain.handle(IPC_CHANNELS.chatLoad, (event) => {
    trustedWindow(event);
    return chatStore.load();
  });
  ipcMain.handle(IPC_CHANNELS.chatSave, (event, input: unknown) => {
    trustedWindow(event);
    return chatStore.save(storedChatSchema.parse(input));
  });
}

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    title: appMetadata.productName,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });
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
    if (url !== allowedUrl) event.preventDefault();
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }

  mainWindow.webContents.once("did-finish-load", () => {
    if (process.env.COMPOSER_DESKTOP_SMOKE !== "1" || !mainWindow) return;
    void mainWindow.webContents
      .executeJavaScript(
        `typeof process === "undefined" &&
         typeof require === "undefined" &&
         typeof window.composer?.planner?.plan === "function" &&
         typeof window.composer?.files?.importAudio === "function" &&
         typeof window.composer?.files?.importAudioData === "function" &&
         typeof window.composer?.files?.deleteStagedAsset === "function" &&
         typeof window.composer?.settings?.getElevenLabs === "function" &&
         typeof window.composer?.settings?.setElevenLabs === "function" &&
         typeof window.composer?.settings?.removeElevenLabs === "function" &&
         typeof window.composer?.settings?.testElevenLabs === "function" &&
         !("ipcRenderer" in window.composer)`,
      )
      .then((secureBoundary: unknown) => {
        if (secureBoundary !== true) {
          console.error("COMPOSER_DESKTOP_SMOKE_SECURITY_FAILED");
          forceClose = true;
          app.exit(1);
          return;
        }
        console.log("COMPOSER_DESKTOP_SMOKE_OK");
        forceClose = true;
        app.quit();
      });
  });

  mainWindow.on("close", (event) => {
    if (forceClose || !projectDirty || !mainWindow || !projectService) return;
    event.preventDefault();
    void projectService
      .promptClose(mainWindow)
      .then((choice) => {
        if (choice === "discard" && mainWindow) {
          forceClose = true;
          mainWindow.close();
        } else if (choice === "save" && mainWindow) {
          mainWindow.webContents.send(IPC_CHANNELS.requestSaveBeforeClose);
        }
      });
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
    forceClose = false;
  });
};

app.setName(appMetadata.productName);

app.whenReady().then(async () => {
  loadDevelopmentEnvironment();
  setDevelopmentDockIcon();
  projectService = new ProjectService(app.getPath("userData"));
  const credentialStore = new ElevenLabsCredentialStore(
    app.getPath("userData"),
    safeStorage,
  );
  const settingsService = new ElevenLabsSettingsService(credentialStore);
  const agentService = new AgentService();
  const chatStore = new ChatStore(() => projectService!.getCurrentProjectDirectory());
  await projectService.initialize();
  protocol.handle("composer-asset", (request) =>
    projectService!.getAssetResponse(request.url),
  );
  registerIpcHandlers(
    projectService,
    settingsService,
    agentService,
    chatStore,
  );
  createWindow();
  await rebuildApplicationMenu();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void projectService?.startNew().then(() => createWindow());
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
