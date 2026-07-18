import { contextBridge, ipcRenderer } from "electron";

import {
  IPC_CHANNELS,
  type ComposerDesktopApi,
  type MenuCommand,
  type OpenProjectResult,
} from "./shared/ipc";

const api: ComposerDesktopApi = {
  version: "0.1.0",
  planner: {
    plan: (request) => ipcRenderer.invoke(IPC_CHANNELS.plannerPlan, request),
  },
  music: {
    generate: (request) =>
      ipcRenderer.invoke(IPC_CHANNELS.musicGenerate, request),
  },
  settings: {
    getElevenLabs: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsGetElevenLabs),
    setElevenLabs: (apiKey) =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsSetElevenLabs, apiKey),
    removeElevenLabs: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsRemoveElevenLabs),
    testElevenLabs: () =>
      ipcRenderer.invoke(IPC_CHANNELS.settingsTestElevenLabs),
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
    setDirty: (dirty) =>
      ipcRenderer.invoke(IPC_CHANNELS.projectSetDirty, dirty),
    confirmDiscard: () =>
      ipcRenderer.invoke(IPC_CHANNELS.projectConfirmDiscard),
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
