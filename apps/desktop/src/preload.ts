import type { EngineStatus, PluginReport } from "@composer/engine";
import { contextBridge, ipcRenderer } from "electron";

import {
  IPC_CHANNELS,
  type ComposerDesktopApi,
  type MenuCommand,
  type OpenProjectResult,
  type PreviewDiscardedByMainEvent,
} from "./shared/ipc";
import type { AgentChunkEnvelope } from "./shared/agent-chat";
import type { SampleLibraryScanProgress } from "./shared/sample-library";
import type { MusicProgressEvent } from "./shared/music-progress-schema";
import type { MusicFinetuneClearSelectionRequest } from "./shared/music-finetune-schema";
import type { McpToolCallRequest, McpToolCallResponse } from "./shared/mcp";

const api: ComposerDesktopApi = {
  version: "0.1.0",
  agent: {
    stream: (request) => ipcRenderer.invoke(IPC_CHANNELS.agentStream, request),
    abort: (requestId) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentAbort, requestId),
    status: () => ipcRenderer.invoke(IPC_CHANNELS.agentStatus),
    onChunk: (listener) => {
      const wrapped = (
        _event: Electron.IpcRendererEvent,
        envelope: AgentChunkEnvelope,
      ) => listener(envelope);
      ipcRenderer.on(IPC_CHANNELS.agentChunk, wrapped);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.agentChunk, wrapped);
    },
  },
  music: {
    generate: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicGenerate, request),
    inpaint: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicInpaint, request),
    extend: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicExtend, request),
    generateWithReference: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicGenerateWithReference, request),
    addLayer: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicAddLayer, request),
    listen: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicListen, request),
    separateStems: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicSeparateStems, request),
    plan: (request) => ipcRenderer.invoke(IPC_CHANNELS.musicPlan, request),
    cancel: (requestId) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicCancel, requestId),
    onProgress: (listener) => {
      const wrapped = (
        _event: Electron.IpcRendererEvent,
        envelope: MusicProgressEvent,
      ) => listener(envelope);
      ipcRenderer.on(IPC_CHANNELS.musicProgress, wrapped);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.musicProgress, wrapped);
    },
    finetunes: {
      list: (filter) =>
        ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneList, filter ?? {}),
      get: (id) => ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneGet, id),
      create: (request) =>
        ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneCreate, request),
      update: (request) =>
        ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneUpdate, request),
      delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneDelete, id),
      getSelection: () =>
        ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneGetSelection),
      setSelection: (request) =>
        ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneSetSelection, request),
      clearSelection: (request?: MusicFinetuneClearSelectionRequest) =>
        ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneClearSelection, request),
      cancel: (requestId) =>
        ipcRenderer.invoke(IPC_CHANNELS.musicFinetuneCancel, requestId),
    },
  },
  settings: {
    setChatModel: (choice) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetChatModel, choice),
    getOpenAi: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetOpenAi),
    setOpenAi: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetOpenAi, input),
    removeOpenAi: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsRemoveOpenAi),
    testOpenAi: () => ipcRenderer.invoke(IPC_CHANNELS.settingsTestOpenAi),
    getElevenLabs: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsGetElevenLabs),
    setElevenLabs: (apiKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetElevenLabs, apiKey),
    removeElevenLabs: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsRemoveElevenLabs),
    testElevenLabs: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsTestElevenLabs),
    getAnthropic: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsGetAnthropic),
    setAnthropic: (apiKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetAnthropic, apiKey),
    removeAnthropic: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsRemoveAnthropic),
    testAnthropic: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsTestAnthropic),
    getGemini: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetGemini),
    setGemini: (apiKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetGemini, apiKey),
    removeGemini: () => ipcRenderer.invoke(IPC_CHANNELS.settingsRemoveGemini),
    testGemini: () => ipcRenderer.invoke(IPC_CHANNELS.settingsTestGemini),
    getMusicProvider: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsGetMusicProvider),
    setMusicProvider: (providerId) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetMusicProvider, providerId),
    getAppearance: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetAppearance),
    setAppearance: (appearance) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetAppearance, appearance),
    getInterfaceSize: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsGetInterfaceSize),
    setInterfaceSize: (size) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetInterfaceSize, size),
    getProjectsFolder: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsGetProjectsFolder),
    chooseProjectsFolder: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsChooseProjectsFolder),
    resetProjectsFolder: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsResetProjectsFolder),
  },
  nativeEngine: {
    getSetting: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineGetSetting),
    setEnabled: (enabled) =>
      ipcRenderer.invoke(IPC_CHANNELS.nativeEngineSetEnabled, enabled),
    start: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineStart),
    send: (message) => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineSend, message),
    onStatus: (listener) => {
      const wrapped = (_event: Electron.IpcRendererEvent, status: EngineStatus) =>
        listener(status);
      ipcRenderer.on(IPC_CHANNELS.nativeEngineStatus, wrapped);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.nativeEngineStatus, wrapped);
    },
    onPlugin: (listener) => {
      const wrapped = (_event: Electron.IpcRendererEvent, report: PluginReport) =>
        listener(report);
      ipcRenderer.on(IPC_CHANNELS.nativeEnginePlugin, wrapped);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.nativeEnginePlugin, wrapped);
    },
    listPlugins: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineListPlugins),
    onExit: (listener) => {
      const wrapped = () => listener();
      ipcRenderer.on(IPC_CHANNELS.nativeEngineExit, wrapped);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.nativeEngineExit, wrapped);
    },
  },
  projects: {
    open: () => ipcRenderer.invoke(IPC_CHANNELS.projectOpen),
    save: (project) => ipcRenderer.invoke(IPC_CHANNELS.projectSave, project),
    saveAs: (project) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectSaveAs, project),
    startNew: () => ipcRenderer.invoke(IPC_CHANNELS.projectStartNew),
    getGeneration: () => ipcRenderer.invoke(IPC_CHANNELS.projectGetGeneration),
    autosave: (project) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectAutosave, project),
    loadRecovery: () => ipcRenderer.invoke(IPC_CHANNELS.projectRecovery),
    setDirty: (state) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectSetDirty, state),
    setViewState: (viewState, projectGeneration) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.projectSetViewState,
        viewState,
        projectGeneration,
      ),
    syncPreviewManifest: (manifest, syncToken) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.projectSyncPreviewManifest,
        manifest,
        syncToken,
      ),
    clearPreviewManifest: (syncToken) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectClearPreviewManifest, syncToken),
    rejectPreviewManifest: (projectGeneration) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.projectRejectPreviewManifest,
        projectGeneration,
      ),
    confirmDiscard: (options) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectConfirmDiscard, options),
  },
  files: {
    importMidi: () => ipcRenderer.invoke(IPC_CHANNELS.importMidi),
    importAudio: () => ipcRenderer.invoke(IPC_CHANNELS.importAudio),
    importAudioData: (name, data, context) =>
      ipcRenderer.invoke(IPC_CHANNELS.importAudioData, name, data, context),
    deleteStagedAsset: (assetPath, context) =>
      ipcRenderer.invoke(IPC_CHANNELS.deleteStagedAsset, assetPath, context),
    exportMidi: (suggestedName, data) =>
      ipcRenderer.invoke(IPC_CHANNELS.exportMidi, suggestedName, data),
    exportWav: (suggestedName, data) =>
      ipcRenderer.invoke(IPC_CHANNELS.exportWav, suggestedName, data),
    exportWavStems: (stems) =>
      ipcRenderer.invoke(IPC_CHANNELS.exportWavStems, stems),
  },
  library: {
    listRoots: () => ipcRenderer.invoke(IPC_CHANNELS.libraryListRoots),
    addRoot: () => ipcRenderer.invoke(IPC_CHANNELS.libraryAddRoot),
    removeRoot: (rootPath) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryRemoveRoot, rootPath),
    listEntries: (forceRefresh) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryListEntries, forceRefresh),
    onScanProgress: (listener) => {
      const wrapped = (
        _event: Electron.IpcRendererEvent,
        progress: SampleLibraryScanProgress,
      ) => listener(progress);
      ipcRenderer.on(IPC_CHANNELS.libraryScanProgress, wrapped);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.libraryScanProgress, wrapped);
    },
    readFile: (entryId) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryReadFile, entryId),
    importEntry: (entryId, context) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryImportEntry, entryId, context),
  },
  chat: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.chatLoad),
    save: (chat) => ipcRenderer.invoke(IPC_CHANNELS.chatSave, chat),
    saveCheckpoint: (id, project) =>
      ipcRenderer.invoke(IPC_CHANNELS.chatSaveCheckpoint, id, project),
    loadCheckpoint: (id) => ipcRenderer.invoke(IPC_CHANNELS.chatLoadCheckpoint, id),
  },
  mcp: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.mcpGetStatus),
    setReady: (ready) => ipcRenderer.invoke(IPC_CHANNELS.mcpSetReady, ready),
    onToolCall: (listener) => {
      const wrapped = (
        _event: Electron.IpcRendererEvent,
        request: McpToolCallRequest,
      ) => listener(request);
      ipcRenderer.on(IPC_CHANNELS.mcpToolCall, wrapped);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.mcpToolCall, wrapped);
    },
    complete: (response: McpToolCallResponse) =>
      ipcRenderer.invoke(IPC_CHANNELS.mcpToolResult, response),
  },
  app: {
    onMenuCommand: (listener) => {
      const wrapped = (_event: Electron.IpcRendererEvent, command: MenuCommand) =>
        listener(command);
      ipcRenderer.on(IPC_CHANNELS.menuCommand, wrapped);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.menuCommand, wrapped);
    },
    setHistoryState: (state) =>
      ipcRenderer.invoke(IPC_CHANNELS.menuSetHistoryState, state),
    onProjectOpened: (listener) => {
      const wrapped = (
        _event: Electron.IpcRendererEvent,
        result: OpenProjectResult,
      ) => listener(result);
      ipcRenderer.on(IPC_CHANNELS.projectOpened, wrapped);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.projectOpened, wrapped);
    },
    onPreviewDiscardedByMain: (listener) => {
      const wrapped = (
        _event: Electron.IpcRendererEvent,
        payload: PreviewDiscardedByMainEvent,
      ) => listener(payload);
      ipcRenderer.on(IPC_CHANNELS.previewDiscardedByMain, wrapped);
      return () =>
        ipcRenderer.removeListener(
          IPC_CHANNELS.previewDiscardedByMain,
          wrapped,
        );
    },
    onSaveBeforeClose: (listener) => {
      const wrapped = () => listener();
      ipcRenderer.on(IPC_CHANNELS.requestSaveBeforeClose, wrapped);
      return () =>
        ipcRenderer.removeListener(
          IPC_CHANNELS.requestSaveBeforeClose,
          wrapped,
        );
    },
    respondToClose: (saved) =>
      ipcRenderer.invoke(IPC_CHANNELS.closeResponse, saved),
  },
};

contextBridge.exposeInMainWorld("composer", api);

export {};
