import { contextBridge, ipcRenderer } from "electron";

import { IPC_CHANNELS, type ComposerDesktopApi } from "./shared/ipc";
import type { MusicFinetuneClearSelectionRequest } from "./shared/music-finetune-schema";
import type { McpToolCallResponse } from "./shared/mcp";

/** Passes on what the main process sends. The subscription returns its own undo. */
const subscribe =
  <Payload>(channel: string) =>
  (listener: (payload: Payload) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: Payload) => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  };

const api: ComposerDesktopApi = {
  agent: {
    stream: (request) => ipcRenderer.invoke(IPC_CHANNELS.agentStream, request),
    abort: (requestId) =>
      ipcRenderer.invoke(IPC_CHANNELS.agentAbort, requestId),
    status: () => ipcRenderer.invoke(IPC_CHANNELS.agentStatus),
    onChunk: subscribe(IPC_CHANNELS.agentChunk),
  },
  credits: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.creditsGet),
    setPayment: (payment) => ipcRenderer.invoke(IPC_CHANNELS.creditsSetPayment, payment),
    onChange: subscribe(IPC_CHANNELS.creditsChanged),
  },
  dictation: {
    transcribe: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.dictationTranscribe, request),
  },
  feedback: {
    send: (feedback) => ipcRenderer.invoke(IPC_CHANNELS.feedbackSend, feedback),
  },
  songs: {
    publish: (song, mp3) => ipcRenderer.invoke(IPC_CHANNELS.songsPublish, song, mp3),
    open: (song) => ipcRenderer.invoke(IPC_CHANNELS.songsOpen, song),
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
    stemModelFile: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicStemModelFile, request),
    isStemModelSaved: () => ipcRenderer.invoke(IPC_CHANNELS.musicStemModelSaved),
    downloadStemModel: (requestId) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicStemModelDownload, requestId),
    onStemModelProgress: subscribe(IPC_CHANNELS.musicStemModelProgress),
    plan: (request) => ipcRenderer.invoke(IPC_CHANNELS.musicPlan, request),
    cancel: (requestId) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicCancel, requestId),
    onProgress: subscribe(IPC_CHANNELS.musicProgress),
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
    getAceMusic: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetAceMusic),
    setAceMusic: (apiKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetAceMusic, apiKey),
    removeAceMusic: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsRemoveAceMusic),
    testAceMusic: () => ipcRenderer.invoke(IPC_CHANNELS.settingsTestAceMusic),
    getMureka: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetMureka),
    setMureka: (apiKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetMureka, apiKey),
    removeMureka: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsRemoveMureka),
    testMureka: () => ipcRenderer.invoke(IPC_CHANNELS.settingsTestMureka),
    getCodex: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGetCodex),
    connectCodex: () => ipcRenderer.invoke(IPC_CHANNELS.settingsConnectCodex),
    disconnectCodex: () => ipcRenderer.invoke(IPC_CHANNELS.settingsDisconnectCodex),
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
    isWelcomeDue: () => ipcRenderer.invoke(IPC_CHANNELS.settingsIsWelcomeDue),
    finishWelcome: () => ipcRenderer.invoke(IPC_CHANNELS.settingsFinishWelcome),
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
  account: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.accountGetStatus),
    getPicture: () => ipcRenderer.invoke(IPC_CHANNELS.accountGetPicture),
    signIn: () => ipcRenderer.invoke(IPC_CHANNELS.accountSignIn),
    signOut: () => ipcRenderer.invoke(IPC_CHANNELS.accountSignOut),
    openPage: (page) => ipcRenderer.invoke(IPC_CHANNELS.accountOpenPage, page),
    onChange: subscribe(IPC_CHANNELS.accountChanged),
    onSignInDeclined: subscribe(IPC_CHANNELS.accountSignInDeclined),
  },
  updates: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.updatesGetStatus),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.updatesInstall),
    onChange: subscribe(IPC_CHANNELS.updatesChanged),
    hasNews: () => ipcRenderer.invoke(IPC_CHANNELS.updatesHasNews),
    markNewsSeen: () => ipcRenderer.invoke(IPC_CHANNELS.updatesMarkNewsSeen),
    openReleaseNotes: () => ipcRenderer.invoke(IPC_CHANNELS.updatesOpenReleaseNotes),
  },
  reports: {
    isEnabled: () => ipcRenderer.invoke(IPC_CHANNELS.reportsIsEnabled),
    setEnabled: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.reportsSetEnabled, enabled),
    error: (error) => ipcRenderer.invoke(IPC_CHANNELS.reportsError, error),
    countFeature: (feature) => ipcRenderer.invoke(IPC_CHANNELS.reportsCountFeature, feature),
  },
  nativeEngine: {
    getSetting: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineGetSetting),
    setEnabled: (enabled) =>
      ipcRenderer.invoke(IPC_CHANNELS.nativeEngineSetEnabled, enabled),
    start: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineStart),
    send: (message) => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineSend, message),
    onStatus: subscribe(IPC_CHANNELS.nativeEngineStatus),
    onPlugin: subscribe(IPC_CHANNELS.nativeEnginePlugin),
    listPlugins: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineListPlugins),
    listSerumPresets: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineListSerumPresets),
    readSerumPreset: (preset) => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineReadSerumPreset, preset),
    startOffline: () => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineStartOffline),
    sendOffline: (id, message) =>
      ipcRenderer.invoke(IPC_CHANNELS.nativeEngineSendOffline, id, message),
    stopOffline: (id) => ipcRenderer.invoke(IPC_CHANNELS.nativeEngineStopOffline, id),
    onExit: subscribe(IPC_CHANNELS.nativeEngineExit),
  },
  projects: {
    open: () => ipcRenderer.invoke(IPC_CHANNELS.projectOpen),
    getLastName: () => ipcRenderer.invoke(IPC_CHANNELS.projectGetLastName),
    openLast: () => ipcRenderer.invoke(IPC_CHANNELS.projectOpenLast),
    save: (project) => ipcRenderer.invoke(IPC_CHANNELS.projectSave, project),
    saveAs: (project) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectSaveAs, project),
    startNew: () => ipcRenderer.invoke(IPC_CHANNELS.projectStartNew),
    getGeneration: () => ipcRenderer.invoke(IPC_CHANNELS.projectGetGeneration),
    autosave: (project, projectGeneration) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectAutosave, project, projectGeneration),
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
    exportSong: (suggestedName, format, data) =>
      ipcRenderer.invoke(IPC_CHANNELS.exportSong, suggestedName, format, data),
    exportWavStems: (stems) =>
      ipcRenderer.invoke(IPC_CHANNELS.exportWavStems, stems),
    showLastExport: () => ipcRenderer.invoke(IPC_CHANNELS.showLastExport),
  },
  library: {
    listRoots: () => ipcRenderer.invoke(IPC_CHANNELS.libraryListRoots),
    addRoot: () => ipcRenderer.invoke(IPC_CHANNELS.libraryAddRoot),
    removeRoot: (rootPath) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryRemoveRoot, rootPath),
    listEntries: (forceRefresh) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryListEntries, forceRefresh),
    onScanProgress: subscribe(IPC_CHANNELS.libraryScanProgress),
    listGenerated: () => ipcRenderer.invoke(IPC_CHANNELS.libraryListGenerated),
    onGeneratedChanged: subscribe(IPC_CHANNELS.libraryGeneratedChanged),
    readFile: (entryId) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryReadFile, entryId),
    importEntry: (entryId, context) =>
      ipcRenderer.invoke(IPC_CHANNELS.libraryImportEntry, entryId, context),
  },
  splice: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.spliceStatus),
    connect: () => ipcRenderer.invoke(IPC_CHANNELS.spliceConnect),
    cancelConnect: () => ipcRenderer.invoke(IPC_CHANNELS.spliceCancelConnect),
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.spliceDisconnect),
    search: (request) => ipcRenderer.invoke(IPC_CHANNELS.spliceSearch, request),
    openPage: (page) => ipcRenderer.invoke(IPC_CHANNELS.spliceOpenPage, page),
    importSound: (sound, context) =>
      ipcRenderer.invoke(IPC_CHANNELS.spliceImportSound, sound, context),
  },
  chat: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.chatLoad),
    save: (chat, projectGeneration) => ipcRenderer.invoke(IPC_CHANNELS.chatSave, chat, projectGeneration),
    saveCheckpoint: (id, project) =>
      ipcRenderer.invoke(IPC_CHANNELS.chatSaveCheckpoint, id, project),
    loadCheckpoint: (id) => ipcRenderer.invoke(IPC_CHANNELS.chatLoadCheckpoint, id),
    onSpend: subscribe(IPC_CHANNELS.aiSpend),
  },
  mcp: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.mcpGetStatus),
    setAllowed: (isAllowed) => ipcRenderer.invoke(IPC_CHANNELS.mcpSetAllowed, isAllowed),
    setReady: (ready) => ipcRenderer.invoke(IPC_CHANNELS.mcpSetReady, ready),
    onToolCall: subscribe(IPC_CHANNELS.mcpToolCall),
    complete: (response: McpToolCallResponse) =>
      ipcRenderer.invoke(IPC_CHANNELS.mcpToolResult, response),
  },
  app: {
    onMenuCommand: subscribe(IPC_CHANNELS.menuCommand),
    setHistoryState: (state) =>
      ipcRenderer.invoke(IPC_CHANNELS.menuSetHistoryState, state),
    onProjectOpened: subscribe(IPC_CHANNELS.projectOpened),
    onPreviewDiscardedByMain: subscribe(IPC_CHANNELS.previewDiscardedByMain),
    onVersionRestored: subscribe(IPC_CHANNELS.versionRestored),
    onSaveBeforeClose: subscribe(IPC_CHANNELS.requestSaveBeforeClose),
    onAutosaveRequested: subscribe(IPC_CHANNELS.requestAutosave),
    respondToAutosave: (requestId, isInProject) =>
      ipcRenderer.invoke(IPC_CHANNELS.autosaveResponse, requestId, isInProject),
    respondToClose: (saved) =>
      ipcRenderer.invoke(IPC_CHANNELS.closeResponse, saved),
  },
};

contextBridge.exposeInMainWorld("composer", api);
