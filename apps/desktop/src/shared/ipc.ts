import type { CodexStatus } from "./codex";
import type { MusicListenRequest, MusicListenResult } from "./music-listen-schema";
import type { MusicLayerRequest, MusicLayerResult } from "@composer/ai-music/music-layer-schema";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type { MusicGenerationRequest, MusicPlanRequest } from "@composer/ai-music/music-generation-schema";
import type { MusicProviderFailureEnvelope } from "@composer/ai-music/errors";
import type { MusicProgressEvent } from "./music-progress-schema";
import type {
  ElevenLabsConnectionTestResult,
  ElevenLabsSettingsStatus,
} from "./elevenlabs-settings";
import type {
  ApiKeyConnectionTestResult,
  ApiKeySettingsStatus,
} from "./api-key-settings";
import type { ChatModelChoice } from "@composer/assistant/chat-models";
import type { MusicProviderId } from "@composer/ai-music/music-provider";
import type { StemModelFileRequest } from "./stem-model";
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";
import type {
  OpenAiConnectionTestResult,
  OpenAiSettingsStatus,
} from "./openai-settings";
import type { AgentChunkEnvelope, AgentStatus } from "./agent-chat";
import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import { AGENT_IPC_CHANNELS } from "./agent-chat";
import type { AiSpend } from "./session-cost";
import type { LoadedChat, StoredChat } from "./chat-file";
import type { DictationRequest } from "./dictation";
import type { PublishSongRequest } from "@composer/cloud/songs-contract";
import type { AiPayment, CreditsStatus } from "./credits";
import type { Feature } from "./features";
import type { Feedback } from "./feedback";
import type {
  McpToolCallRequest,
  McpToolCallResponse,
  OtherAppsStatus,
} from "./mcp";
import type { Project } from "@composer/song";
import type { SyncPreviewManifestInput } from "./preview-manifest";
import type { EngineStatus, OfflineReply, PluginReport } from "@composer/engine";
import type { Appearance } from "./appearance";
import type { AppUpdateStatus } from "./app-update";
import type { ErrorText } from "@composer/cloud/error-text";
import type { ComposerAccountStatus, WebsitePage } from "./composer-account";
import type { InstalledPlugin, NativeEngineSetting, PluginPreset } from "./native-engine";
import type { InterfaceSize } from "./interface-size";
import type { ProjectsFolderStatus } from "./projects-folder";
import type { ProjectViewState } from "./project-view-state";
import type { SongFormat } from "./song-formats";
import type { TimedSection } from "@composer/ai-music/result";
import type { MusicGenerationSuccessMetadata } from "@composer/song/music-generation-provenance";
import type { MusicExtendRequest } from "@composer/desktop/shared/music-extend-schema";
import type { MusicInpaintRequest } from "@composer/desktop/shared/music-inpaint-schema";
import type { MusicReferenceConditioningRequest } from "@composer/desktop/shared/music-reference-conditioning-schema";
import type {
  MusicStemSeparationRequest,
  MusicStemSeparationSuccess,
} from "@composer/desktop/shared/music-stem-separation-schema";
import type {
  MusicFinetune,
  MusicFinetuneClearSelectionRequest,
  MusicFinetuneCreateCancelledEnvelope,
  MusicFinetuneCreateConfirmationRequiredEnvelope,
  MusicFinetuneCreateRequest,
  MusicFinetuneListFilter,
  MusicFinetuneListPage,
  MusicFinetuneProviderFailureEnvelope,
  MusicFinetuneSelection,
  MusicFinetuneSetSelectionRequest,
  MusicFinetuneUpdateRequest,
} from "./music-finetune-schema";
import type {
  SampleLibraryEntry,
  SampleLibraryRoot,
  SampleLibraryScanProgress,
  SampleLibraryScanResult,
} from "./sample-library";
import type {
  SpliceNeedsPlan,
  SpliceSearchRequest,
  SpliceSearchResult,
  SpliceSoundRef,
  SpliceStatus,
} from "./splice";

export const SONG_PLACES = ["page", "x"] as const;
export type SongPlace = (typeof SONG_PLACES)[number];

export const IPC_CHANNELS = {
  ...AGENT_IPC_CHANNELS,
  dictationTranscribe: "dictation:transcribe",
  feedbackSend: "feedback:send",
  songsPublish: "songs:publish",
  songsOpen: "songs:open",
  musicGenerate: "music:generate",
  musicInpaint: "music:inpaint",
  musicExtend: "music:extend",
  musicGenerateWithReference: "music:generate-with-reference",
  musicAddLayer: "music:add-layer",
  musicListen: "music:listen",
  musicSeparateStems: "music:separate-stems",
  musicStemModelFile: "music:stem-model-file",
  musicStemModelSaved: "music:stem-model-saved",
  musicStemModelDownload: "music:stem-model-download",
  musicStemModelProgress: "music:stem-model-progress",
  musicPlan: "music:plan",
  musicCancel: "music:cancel",
  musicProgress: "music:progress",
  musicFinetuneList: "music:finetune:list",
  musicFinetuneGet: "music:finetune:get",
  musicFinetuneCreate: "music:finetune:create",
  musicFinetuneUpdate: "music:finetune:update",
  musicFinetuneDelete: "music:finetune:delete",
  musicFinetuneGetSelection: "music:finetune:get-selection",
  musicFinetuneSetSelection: "music:finetune:set-selection",
  musicFinetuneClearSelection: "music:finetune:clear-selection",
  musicFinetuneCancel: "music:finetune:cancel",
  settingsGetElevenLabs: "settings:elevenlabs:get",
  settingsSetElevenLabs: "settings:elevenlabs:set",
  settingsRemoveElevenLabs: "settings:elevenlabs:remove",
  settingsTestElevenLabs: "settings:elevenlabs:test",
  settingsGetAceMusic: "settings:ace-music:get",
  settingsSetAceMusic: "settings:ace-music:set",
  settingsRemoveAceMusic: "settings:ace-music:remove",
  settingsTestAceMusic: "settings:ace-music:test",
  settingsGetMureka: "settings:mureka:get",
  settingsSetMureka: "settings:mureka:set",
  settingsRemoveMureka: "settings:mureka:remove",
  settingsTestMureka: "settings:mureka:test",
  settingsGetCodex: "settings:codex:get",
  settingsConnectCodex: "settings:codex:connect",
  settingsDisconnectCodex: "settings:codex:disconnect",
  settingsGetAnthropic: "settings:anthropic:get",
  settingsSetAnthropic: "settings:anthropic:set",
  settingsRemoveAnthropic: "settings:anthropic:remove",
  settingsTestAnthropic: "settings:anthropic:test",
  settingsGetGemini: "settings:gemini:get",
  settingsSetGemini: "settings:gemini:set",
  settingsRemoveGemini: "settings:gemini:remove",
  settingsTestGemini: "settings:gemini:test",
  settingsGetMusicProvider: "settings:music-provider:get",
  settingsSetMusicProvider: "settings:music-provider:set",
  settingsSetChatModel: "settings:chat-model:set",
  settingsGetOpenAi: "settings:openai:get",
  settingsSetOpenAi: "settings:openai:set",
  settingsRemoveOpenAi: "settings:openai:remove",
  settingsTestOpenAi: "settings:openai:test",
  settingsGetAppearance: "settings:appearance:get",
  settingsSetAppearance: "settings:appearance:set",
  settingsIsWelcomeDue: "settings:welcome:is-due",
  settingsFinishWelcome: "settings:welcome:finish",
  settingsGetInterfaceSize: "settings:interface-size:get",
  settingsSetInterfaceSize: "settings:interface-size:set",
  settingsGetProjectsFolder: "settings:projects-folder:get",
  settingsChooseProjectsFolder: "settings:projects-folder:choose",
  settingsResetProjectsFolder: "settings:projects-folder:reset",
  accountGetStatus: "account:get-status",
  accountGetPicture: "account:get-picture",
  accountSignIn: "account:sign-in",
  accountSignOut: "account:sign-out",
  accountOpenPage: "account:open-page",
  accountChanged: "account:changed",
  accountSignInDeclined: "account:sign-in-declined",
  reportsIsEnabled: "reports:is-enabled",
  reportsSetEnabled: "reports:set-enabled",
  reportsError: "reports:error",
  reportsCountFeature: "reports:count-feature",
  nativeEngineGetSetting: "native-engine:get-setting",
  nativeEngineSetEnabled: "native-engine:set-enabled",
  nativeEngineStart: "native-engine:start",
  nativeEngineSend: "native-engine:send",
  nativeEngineStatus: "native-engine:status",
  nativeEngineExit: "native-engine:exit",
  nativeEnginePlugin: "native-engine:plugin",
  nativeEngineListPlugins: "native-engine:list-plugins",
  nativeEngineListSerumPresets: "native-engine:list-serum-presets",
  nativeEngineReadSerumPreset: "native-engine:read-serum-preset",
  nativeEngineStartOffline: "native-engine:start-offline",
  nativeEngineSendOffline: "native-engine:send-offline",
  nativeEngineStopOffline: "native-engine:stop-offline",
  projectOpen: "project:open",
  projectGetLastName: "project:get-last-name",
  projectOpenLast: "project:open-last",
  projectSave: "project:save",
  projectSaveAs: "project:save-as",
  projectStartNew: "project:start-new",
  projectAutosave: "project:autosave",
  projectRecovery: "project:recovery",
  projectSetDirty: "project:set-dirty",
  projectSetViewState: "project:set-view-state",
  projectSyncPreviewManifest: "project:sync-preview-manifest",
  projectClearPreviewManifest: "project:clear-preview-manifest",
  projectRejectPreviewManifest: "project:reject-preview-manifest",
  projectConfirmDiscard: "project:confirm-discard",
  importMidi: "file:import-midi",
  importAudio: "file:import-audio",
  importAudioData: "file:import-audio-data",
  deleteStagedAsset: "file:delete-staged-asset",
  exportMidi: "file:export-midi",
  exportSong: "file:export-song",
  exportWavStems: "file:export-wav-stems",
  showLastExport: "file:show-last-export",
  libraryListRoots: "library:list-roots",
  libraryAddRoot: "library:add-root",
  libraryRemoveRoot: "library:remove-root",
  libraryListEntries: "library:list-entries",
  libraryScanProgress: "library:scan-progress",
  libraryListGenerated: "library:list-generated",
  libraryGeneratedChanged: "library:generated-changed",
  libraryReadFile: "library:read-file",
  libraryImportEntry: "library:import-entry",
  spliceStatus: "splice:status",
  spliceConnect: "splice:connect",
  spliceCancelConnect: "splice:cancel-connect",
  spliceDisconnect: "splice:disconnect",
  spliceSearch: "splice:search",
  spliceOpenPage: "splice:open-page",
  spliceImportSound: "splice:import-sound",
  projectGetGeneration: "project:get-generation",
  menuCommand: "menu:command",
  menuSetHistoryState: "menu:set-history-state",
  projectOpened: "menu:project-opened",
  previewDiscardedByMain: "project:preview-discarded-by-main",
  requestSaveBeforeClose: "app:request-save-before-close",
  requestAutosave: "app:request-autosave",
  autosaveResponse: "app:autosave-response",
  versionRestored: "menu:version-restored",
  closeResponse: "app:close-response",
  chatLoad: "chat:load",
  chatSave: "chat:save",
  chatSaveCheckpoint: "chat:save-checkpoint",
  chatLoadCheckpoint: "chat:load-checkpoint",
  aiSpend: "chat:ai-spend",
  creditsGet: "credits:get",
  creditsSetPayment: "credits:set-payment",
  creditsChanged: "credits:changed",
  updatesGetStatus: "updates:get-status",
  updatesInstall: "updates:install",
  updatesChanged: "updates:changed",
  updatesHasNews: "updates:has-news",
  updatesMarkNewsSeen: "updates:mark-news-seen",
  updatesOpenReleaseNotes: "updates:open-release-notes",
  mcpGetStatus: "mcp:get-status",
  mcpSetAllowed: "mcp:set-allowed",
  mcpSetReady: "mcp:set-ready",
  mcpToolCall: "mcp:tool-call",
  mcpToolResult: "mcp:tool-result",
} as const;

export type MenuCommand =
  | "new"
  | "open"
  | "save"
  | "saveAs"
  | "settings"
  | "shortcuts"
  | "welcome"
  | "whatsNew"
  | "feedback"
  | "undo"
  | "redo";

export interface EditHistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

export interface RecentProject {
  name: string;
  filePath: string;
  openedAt: string;
}

export interface ProjectDirtyState {
  contentDirty: boolean;
  previewActive: boolean;
  projectGeneration: number;
  sequence: number;
}

export interface ProjectSessionResult {
  projectGeneration: number;
  viewState: ProjectViewState;
  discardedStalePreview?: boolean;
  stalePreviewAssetsRemoved?: number;
}

export interface OpenProjectResult extends ProjectSessionResult {
  project: Project;
  /** Set for a song from crash recovery, which no project folder holds yet. */
  isUnsaved?: boolean;
}

export interface ImportContext {
  projectGeneration: number;
}

export interface SaveProjectResult {
  saved: true;
  /** What the project is called now. Save As names it after its folder. */
  name: string;
}

export interface AutosaveProjectResult {
  /** False for a song without a project, which only got a recovery copy. */
  isInProject: boolean;
}

export interface RestoredVersion {
  project: Project;
  projectGeneration: number;
}

export interface RejectPreviewManifestResult {
  deleted: string[];
  failures: string[];
}

export interface ConfirmDiscardOptions {
  hasUnsavedContent: boolean;
  hasActivePreview: boolean;
  projectGeneration?: number;
}

export interface PreviewDiscardedByMainEvent {
  projectGeneration: number;
}

export interface ImportedMidiFile {
  name: string;
  data: Uint8Array;
}

export interface ImportedAudioFile {
  name: string;
  assetPath: string;
  url: string;
  /** Successful generation metadata from the main process. */
  generationSuccess?: MusicGenerationSuccessMetadata;
  /** When the sections of a generated song play, if the music service said so. */
  songSections?: readonly TimedSection[];
}

export interface StemWavExport {
  fileName: string;
  data: Uint8Array;
}

export interface ComposerDesktopApi {
  agent: {
    /** Starts streaming one agent turn; resolves when the stream ends. */
    stream(request: AgentStreamRequest): Promise<void>;
    abort(requestId: string): Promise<void>;
    status(): Promise<AgentStatus>;
    onChunk(listener: (envelope: AgentChunkEnvelope) => void): () => void;
  };
  credits: {
    get(): Promise<CreditsStatus>;
    setPayment(payment: AiPayment): Promise<CreditsStatus>;
    /** Hears when someone signs in or out, and when a request was paid. */
    onChange(listener: (status: CreditsStatus) => void): () => void;
  };
  dictation: {
    /** Uploads speech and returns its words, or an empty text if there were none. */
    transcribe(request: DictationRequest): Promise<string>;
  };
  feedback: {
    /** Rejects if it could not be sent. */
    send(feedback: Feedback): Promise<void>;
  };
  songs: {
    /** Puts an MP3 on Composer's website. Gives the address of its page. */
    publish(song: PublishSongRequest, mp3: Uint8Array): Promise<string>;
    /** Opens a song that was just published in the browser: its page, or a post on X with its link. */
    open(song: { url: string; title: string; place: SongPlace }): Promise<void>;
  };
  music: {
    generate(
      request: MusicGenerationRequest,
    ): Promise<ImportedAudioFile | MusicProviderFailureEnvelope>;
    inpaint(
      request: MusicInpaintRequest,
    ): Promise<ImportedAudioFile | MusicProviderFailureEnvelope>;
    /** Returns the clip's audio with a new part before, inside or after it. */
    extend(
      request: MusicExtendRequest,
    ): Promise<ImportedAudioFile | MusicProviderFailureEnvelope>;
    generateWithReference(
      request: MusicReferenceConditioningRequest,
    ): Promise<ImportedAudioFile | MusicProviderFailureEnvelope>;
    addLayer(
      request: MusicLayerRequest,
    ): Promise<MusicLayerResult | MusicProviderFailureEnvelope>;
    /** Uploads audio for Gemini or Codex to describe, whichever provider makes music. */
    listen(
      request: MusicListenRequest,
    ): Promise<MusicListenResult | MusicProviderFailureEnvelope>;
    separateStems(
      request: MusicStemSeparationRequest,
    ): Promise<MusicStemSeparationSuccess | MusicProviderFailureEnvelope>;
    /** Whether the model that splits stems on this computer is there already. */
    isStemModelSaved(): Promise<boolean>;
    /** Downloads what is missing of the model. `cancel` stops it. */
    downloadStemModel(requestId: string): Promise<null | MusicProviderFailureEnvelope>;
    /** How much of the model is there, from 0 to 1, while it downloads. */
    onStemModelProgress(listener: (fraction: number) => void): () => void;
    /** One file of the model. */
    stemModelFile(
      request: StemModelFileRequest,
    ): Promise<Uint8Array<ArrayBuffer> | MusicProviderFailureEnvelope>;
    /** Drafts a composition plan via the active music provider. */
    plan(
      request: MusicPlanRequest,
    ): Promise<CompositionPlan | MusicProviderFailureEnvelope>;
    /** Aborts an in-flight music request by request id. */
    cancel(requestId: string): Promise<void>;
    /** Subscribes to sanitized music generation progress for a request id. */
    onProgress(listener: (event: MusicProgressEvent) => void): () => void;
    finetunes: {
      list(
        filter?: MusicFinetuneListFilter,
      ): Promise<
        MusicFinetuneListPage | MusicFinetuneProviderFailureEnvelope
      >;
      get(
        id: string,
      ): Promise<MusicFinetune | MusicFinetuneProviderFailureEnvelope>;
      create(
        request: MusicFinetuneCreateRequest,
      ): Promise<
        | MusicFinetune
        | MusicFinetuneProviderFailureEnvelope
        | MusicFinetuneCreateConfirmationRequiredEnvelope
        | MusicFinetuneCreateCancelledEnvelope
      >;
      update(
        request: MusicFinetuneUpdateRequest,
      ): Promise<MusicFinetune | MusicFinetuneProviderFailureEnvelope>;
      delete(
        id: string,
      ): Promise<
        { deleted: true } | MusicFinetuneProviderFailureEnvelope
      >;
      getSelection(): Promise<MusicFinetuneSelection | null>;
      setSelection(
        request: MusicFinetuneSetSelectionRequest,
      ): Promise<
        MusicFinetuneSelection | MusicFinetuneProviderFailureEnvelope
      >;
      clearSelection(
        request?: MusicFinetuneClearSelectionRequest,
      ): Promise<MusicFinetuneSelection | null>;
      cancel(requestId: string): Promise<void>;
    };
  };
  settings: {
    setChatModel(choice: ChatModelChoice): Promise<AgentStatus>;
    getOpenAi(): Promise<OpenAiSettingsStatus>;
    setOpenAi(input: {
      apiKey: string;
      baseURL?: string;
      model?: string;
    }): Promise<OpenAiSettingsStatus>;
    removeOpenAi(): Promise<OpenAiSettingsStatus>;
    testOpenAi(): Promise<OpenAiConnectionTestResult>;
    getElevenLabs(): Promise<ElevenLabsSettingsStatus>;
    setElevenLabs(apiKey: string): Promise<ElevenLabsSettingsStatus>;
    removeElevenLabs(): Promise<ElevenLabsSettingsStatus>;
    testElevenLabs(): Promise<ElevenLabsConnectionTestResult>;
    getAceMusic(): Promise<ApiKeySettingsStatus>;
    setAceMusic(apiKey: string): Promise<ApiKeySettingsStatus>;
    removeAceMusic(): Promise<ApiKeySettingsStatus>;
    testAceMusic(): Promise<ApiKeyConnectionTestResult>;
    getMureka(): Promise<ApiKeySettingsStatus>;
    setMureka(apiKey: string): Promise<ApiKeySettingsStatus>;
    removeMureka(): Promise<ApiKeySettingsStatus>;
    testMureka(): Promise<ApiKeyConnectionTestResult>;
    getCodex(): Promise<CodexStatus>;
    connectCodex(): Promise<CodexStatus>;
    disconnectCodex(): Promise<CodexStatus>;
    getAnthropic(): Promise<ApiKeySettingsStatus>;
    setAnthropic(apiKey: string): Promise<ApiKeySettingsStatus>;
    removeAnthropic(): Promise<ApiKeySettingsStatus>;
    testAnthropic(): Promise<ApiKeyConnectionTestResult>;
    getGemini(): Promise<ApiKeySettingsStatus>;
    setGemini(apiKey: string): Promise<ApiKeySettingsStatus>;
    removeGemini(): Promise<ApiKeySettingsStatus>;
    testGemini(): Promise<ApiKeyConnectionTestResult>;
    getMusicProvider(): Promise<MusicProviderStatus>;
    setMusicProvider(
      providerId: MusicProviderId,
    ): Promise<MusicProviderStatus>;
    getAppearance(): Promise<Appearance>;
    setAppearance(appearance: Appearance): Promise<void>;
    /** True until the welcome screen was closed once on this computer. */
    isWelcomeDue(): Promise<boolean>;
    finishWelcome(): Promise<void>;
    getInterfaceSize(): Promise<InterfaceSize>;
    setInterfaceSize(size: InterfaceSize): Promise<void>;
    getProjectsFolder(): Promise<ProjectsFolderStatus>;
    /** Asks the user for a folder. Null if they cancel. */
    chooseProjectsFolder(): Promise<ProjectsFolderStatus | null>;
    resetProjectsFolder(): Promise<ProjectsFolderStatus>;
  };
  account: {
    getStatus(): Promise<ComposerAccountStatus>;
    /** A data: address, or null for someone without a picture. */
    getPicture(): Promise<string | null>;
    /** Opens the browser. `onChange` tells when they are signed in. */
    signIn(): Promise<void>;
    signOut(): Promise<void>;
    /** Opens a page of Composer's website in the browser. */
    openPage(page: WebsitePage): Promise<void>;
    onChange(listener: (status: ComposerAccountStatus) => void): () => void;
    onSignInDeclined(listener: () => void): () => void;
  };
  updates: {
    getStatus(): Promise<AppUpdateStatus>;
    /** Restarts into an update that is ready, or opens the page to download it from. */
    install(): Promise<void>;
    onChange(listener: (status: AppUpdateStatus) => void): () => void;
    /** True for a few days after an update, until someone saw what is new. */
    hasNews(): Promise<boolean>;
    markNewsSeen(): Promise<void>;
    /** Opens all that is new in this version, in the browser. */
    openReleaseNotes(): Promise<void>;
  };
  /** What Composer tells us about errors and use. */
  reports: {
    isEnabled(): Promise<boolean>;
    setEnabled(enabled: boolean): Promise<void>;
    error(error: ErrorText): Promise<void>;
    countFeature(feature: Feature): Promise<void>;
  };
  nativeEngine: {
    getSetting(): Promise<NativeEngineSetting>;
    setEnabled(enabled: boolean): Promise<void>;
    /** Starts the engine afresh. */
    start(): Promise<void>;
    /** Passes on a message from `EngineCommands`. */
    send(message: Uint8Array): Promise<void>;
    onStatus(listener: (status: EngineStatus) => void): () => void;
    /** Something happened to a plugin that `EngineCommands` added. */
    onPlugin(listener: (report: PluginReport) => void): () => void;
    listPlugins(): Promise<InstalledPlugin[]>;
    /** What `readSerumPreset` takes: each preset of Serum on this computer, as "folder/name". */
    listSerumPresets(): Promise<string[]>;
    /** One of those. Fails if it is gone or damaged. */
    readSerumPreset(preset: string): Promise<PluginPreset>;
    /** The engine crashed or could not start. */
    onExit(listener: () => void): () => void;
    /** Starts another engine, without a device, and returns what to call it. Stop it when done. */
    startOffline(): Promise<number>;
    /** Passes on a message from `EngineCommands`. Fails once that engine has ended. */
    sendOffline(id: number, message: Uint8Array): Promise<OfflineReply>;
    stopOffline(id: number): Promise<void>;
  };
  projects: {
    open(): Promise<OpenProjectResult | null>;
    /** The name of the song that was open before this one, or null without one. */
    getLastName(): Promise<string | null>;
    openLast(): Promise<OpenProjectResult | null>;
    save(project: Project): Promise<SaveProjectResult | null>;
    saveAs(project: Project): Promise<SaveProjectResult | null>;
    startNew(): Promise<ProjectSessionResult>;
    getGeneration(): Promise<ProjectSessionResult>;
    autosave(project: Project, projectGeneration: number): Promise<AutosaveProjectResult>;
    loadRecovery(): Promise<OpenProjectResult | null>;
    setDirty(state: ProjectDirtyState): Promise<void>;
    setViewState(
      viewState: ProjectViewState,
      projectGeneration: number,
    ): Promise<void>;
    syncPreviewManifest(
      manifest: SyncPreviewManifestInput,
      syncToken: number,
    ): Promise<void>;
    clearPreviewManifest(syncToken: number): Promise<void>;
    rejectPreviewManifest(
      projectGeneration: number,
    ): Promise<RejectPreviewManifestResult>;
    confirmDiscard(options?: ConfirmDiscardOptions): Promise<boolean>;
  };
  files: {
    importMidi(): Promise<ImportedMidiFile | null>;
    importAudio(): Promise<ImportedAudioFile | null>;
    /** Import a dropped audio file by writing its bytes into project assets. */
    importAudioData(
      name: string,
      data: Uint8Array,
      /** `madeFrom` is the project's file that this audio was made from, if any. */
      context: ImportContext & { madeFrom?: string },
    ): Promise<ImportedAudioFile>;
    /** Remove a staged asset when renderer-side import validation fails. */
    deleteStagedAsset(assetPath: string, context: ImportContext): Promise<void>;
    exportMidi(suggestedName: string, data: Uint8Array): Promise<boolean>;
    exportSong(
      suggestedName: string,
      format: SongFormat,
      data: Uint8Array,
    ): Promise<boolean>;
    exportWavStems(stems: StemWavExport[]): Promise<boolean>;
    /** Shows what this window exported last in Finder. */
    showLastExport(): Promise<void>;
  };
  library: {
    listRoots(): Promise<SampleLibraryRoot[]>;
    addRoot(): Promise<SampleLibraryRoot | null>;
    removeRoot(rootPath: string): Promise<SampleLibraryRoot[]>;
    listEntries(forceRefresh?: boolean): Promise<SampleLibraryScanResult>;
    onScanProgress(
      listener: (progress: SampleLibraryScanProgress) => void,
    ): () => void;
    /** Audio generated in any project, newest first. */
    listGenerated(): Promise<SampleLibraryEntry[]>;
    onGeneratedChanged(listener: () => void): () => void;
    readFile(entryId: string): Promise<{ name: string; data: Uint8Array }>;
    /** Stage a library sample into the current project (path-gated). */
    importEntry(
      entryId: string,
      context: ImportContext,
    ): Promise<ImportedAudioFile>;
  };
  splice: {
    status(): Promise<SpliceStatus>;
    /** Signs in through the browser, and settles once the person is back. */
    connect(): Promise<SpliceStatus>;
    cancelConnect(): Promise<void>;
    disconnect(): Promise<SpliceStatus>;
    search(request: SpliceSearchRequest): Promise<SpliceSearchResult>;
    openPage(page: string): Promise<void>;
    /** Downloads a sound into the current project. A new one costs a Splice credit. */
    importSound(
      sound: SpliceSoundRef,
      context: ImportContext,
    ): Promise<ImportedAudioFile | SpliceNeedsPlan>;
  };
  app: {
    onMenuCommand(listener: (command: MenuCommand) => void): () => void;
    setHistoryState(state: EditHistoryState): Promise<void>;
    onProjectOpened(listener: (result: OpenProjectResult) => void): () => void;
    onPreviewDiscardedByMain(
      listener: (event: PreviewDiscardedByMainEvent) => void,
    ): () => void;
    /** The person picked an older version of the open project. */
    onVersionRestored(listener: (version: RestoredVersion) => void): () => void;
    onSaveBeforeClose(listener: () => void): () => void;
    /** Composer is about to leave the song, so changes can't wait for the next autosave. */
    onAutosaveRequested(listener: (requestId: number) => void): () => void;
    respondToAutosave(requestId: number, isInProject: boolean): Promise<void>;
    respondToClose(saved: boolean): Promise<void>;
  };
  chat: {
    load(): Promise<LoadedChat | null>;
    /** Fails if another project has opened since the one from `projectGeneration`. */
    save(chat: StoredChat, projectGeneration: number): Promise<void>;
    /** Keeps a state of the song in its folder, for `loadCheckpoint` with the same id. */
    saveCheckpoint(id: string, project: Project): Promise<void>;
    loadCheckpoint(id: string): Promise<Project | null>;
    /** Hears of every paid request, to chat and music models alike. */
    onSpend(listener: (spend: AiSpend) => void): () => void;
  };
  mcp: {
    status(): Promise<OtherAppsStatus>;
    setAllowed(isAllowed: boolean): Promise<OtherAppsStatus>;
    setReady(ready: boolean): Promise<void>;
    onToolCall(listener: (request: McpToolCallRequest) => void): () => void;
    complete(response: McpToolCallResponse): Promise<void>;
  };
}

declare global {
  interface Window {
    composer: ComposerDesktopApi;
  }
}
