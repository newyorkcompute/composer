import type {
  ComposerPlan,
  ComposerRequest,
} from "./composer-planner-schema";
import type {
  CompositionPlan,
  MusicGenerationRequest,
  MusicPlanRequest,
} from "./music-generation-schema";
import type { MusicProviderFailureEnvelope } from "./music-generation-failure";
import type { MusicProgressEvent } from "./music-progress-schema";
import type {
  ElevenLabsConnectionTestResult,
  ElevenLabsSettingsStatus,
} from "./elevenlabs-settings";
import type {
  OpenAiConnectionTestResult,
  OpenAiSettingsStatus,
} from "./openai-settings";
import type {
  AgentChunkEnvelope,
  AgentStatus,
  AgentStreamRequest,
} from "./agent-chat";
import { AGENT_IPC_CHANNELS } from "./agent-chat";
import type { StoredChat } from "./chat-file";
import type {
  McpServerStatus,
  McpToolCallRequest,
  McpToolCallResponse,
} from "./mcp";
import type { Project } from "../renderer/lib/project";
import type { SyncPreviewManifestInput } from "./preview-manifest";
import type { MusicGenerationSuccessMetadata } from "@composer/desktop/shared/music-generation-provenance";
import type { MusicInpaintConfirmationRequiredEnvelope } from "@composer/desktop/shared/music-inpaint-schema";
import type { MusicInpaintRequest } from "@composer/desktop/shared/music-inpaint-schema";
import type {
  MusicReferenceConditioningConfirmationRequiredEnvelope,
  MusicReferenceConditioningRequest,
} from "@composer/desktop/shared/music-reference-conditioning-schema";
import type {
  MusicStemSeparationConfirmationRequiredEnvelope,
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
  SampleLibraryRoot,
  SampleLibraryScanResult,
} from "./sample-library";
import type { PluginDescriptor } from "./plugins";

export const IPC_CHANNELS = {
  ...AGENT_IPC_CHANNELS,
  plannerPlan: "planner:plan",
  musicGenerate: "music:generate",
  musicInpaint: "music:inpaint",
  musicGenerateWithReference: "music:generate-with-reference",
  musicSeparateStems: "music:separate-stems",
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
  settingsGetOpenAi: "settings:openai:get",
  settingsSetOpenAi: "settings:openai:set",
  settingsRemoveOpenAi: "settings:openai:remove",
  settingsTestOpenAi: "settings:openai:test",
  projectOpen: "project:open",
  projectSave: "project:save",
  projectSaveAs: "project:save-as",
  projectStartNew: "project:start-new",
  projectAutosave: "project:autosave",
  projectRecovery: "project:recovery",
  projectSetDirty: "project:set-dirty",
  projectSyncPreviewManifest: "project:sync-preview-manifest",
  projectClearPreviewManifest: "project:clear-preview-manifest",
  projectRejectPreviewManifest: "project:reject-preview-manifest",
  projectConfirmDiscard: "project:confirm-discard",
  importMidi: "file:import-midi",
  importAudio: "file:import-audio",
  importAudioData: "file:import-audio-data",
  deleteStagedAsset: "file:delete-staged-asset",
  exportMidi: "file:export-midi",
  exportWav: "file:export-wav",
  exportWavStems: "file:export-wav-stems",
  libraryListRoots: "library:list-roots",
  libraryAddRoot: "library:add-root",
  libraryRemoveRoot: "library:remove-root",
  libraryListEntries: "library:list-entries",
  libraryReadFile: "library:read-file",
  libraryImportEntry: "library:import-entry",
  pluginsList: "plugins:list",
  pluginsListUser: "plugins:list-user",
  pluginsGetRoot: "plugins:get-root",
  pluginsRevealFolder: "plugins:reveal-folder",
  projectGetGeneration: "project:get-generation",
  menuCommand: "menu:command",
  menuSetHistoryState: "menu:set-history-state",
  projectOpened: "menu:project-opened",
  previewDiscardedByMain: "project:preview-discarded-by-main",
  requestSaveBeforeClose: "app:request-save-before-close",
  closeResponse: "app:close-response",
  chatLoad: "chat:load",
  chatSave: "chat:save",
  mcpGetStatus: "mcp:get-status",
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
  discardedStalePreview?: boolean;
  stalePreviewAssetsRemoved?: number;
}

export interface OpenProjectResult extends ProjectSessionResult {
  project: Project;
}

export interface ImportContext {
  projectGeneration: number;
}

export interface SaveProjectResult {
  saved: true;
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
  /** Successful ElevenLabs generation metadata from the main process. */
  generationSuccess?: MusicGenerationSuccessMetadata;
}

export interface StemWavExport {
  fileName: string;
  data: Uint8Array;
}

export interface ComposerDesktopApi {
  version: string;
  agent: {
    /** Starts streaming one agent turn; resolves when the stream ends. */
    stream(request: AgentStreamRequest): Promise<void>;
    abort(requestId: string): Promise<void>;
    status(): Promise<AgentStatus>;
    onChunk(listener: (envelope: AgentChunkEnvelope) => void): () => void;
  };
  planner: {
    plan(request: ComposerRequest): Promise<ComposerPlan | null>;
  };
  music: {
    generate(
      request: MusicGenerationRequest,
    ): Promise<ImportedAudioFile | MusicProviderFailureEnvelope>;
    inpaint(
      request: MusicInpaintRequest,
    ): Promise<
      | ImportedAudioFile
      | MusicProviderFailureEnvelope
      | MusicInpaintConfirmationRequiredEnvelope
    >;
    generateWithReference(
      request: MusicReferenceConditioningRequest,
    ): Promise<
      | ImportedAudioFile
      | MusicProviderFailureEnvelope
      | MusicReferenceConditioningConfirmationRequiredEnvelope
    >;
    separateStems(
      request: MusicStemSeparationRequest,
    ): Promise<
      | MusicStemSeparationSuccess
      | MusicProviderFailureEnvelope
      | MusicStemSeparationConfirmationRequiredEnvelope
    >;
    /** Drafts an ElevenLabs composition plan (free; no credits). */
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
  };
  projects: {
    open(): Promise<OpenProjectResult | null>;
    save(project: Project): Promise<SaveProjectResult | null>;
    saveAs(project: Project): Promise<SaveProjectResult | null>;
    startNew(): Promise<ProjectSessionResult>;
    getGeneration(): Promise<ProjectSessionResult>;
    autosave(project: Project): Promise<void>;
    loadRecovery(): Promise<OpenProjectResult | null>;
    setDirty(state: ProjectDirtyState): Promise<void>;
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
      context: ImportContext,
    ): Promise<ImportedAudioFile>;
    /** Remove a staged asset when renderer-side import validation fails. */
    deleteStagedAsset(assetPath: string, context: ImportContext): Promise<void>;
    exportMidi(suggestedName: string, data: Uint8Array): Promise<boolean>;
    exportWav(suggestedName: string, data: Uint8Array): Promise<boolean>;
    exportWavStems(stems: StemWavExport[]): Promise<boolean>;
  };
  library: {
    listRoots(): Promise<SampleLibraryRoot[]>;
    addRoot(): Promise<SampleLibraryRoot | null>;
    removeRoot(rootPath: string): Promise<SampleLibraryRoot[]>;
    listEntries(forceRefresh?: boolean): Promise<SampleLibraryScanResult>;
    readFile(entryId: string): Promise<{ name: string; data: Uint8Array }>;
    /** Stage a library sample into the current project (path-gated). */
    importEntry(
      entryId: string,
      context: ImportContext,
    ): Promise<ImportedAudioFile>;
  };
  plugins: {
    list(): Promise<PluginDescriptor[]>;
    listUser(): Promise<PluginDescriptor[]>;
    getRoot(): Promise<string>;
    revealFolder(): Promise<void>;
  };
  app: {
    onMenuCommand(listener: (command: MenuCommand) => void): () => void;
    setHistoryState(state: EditHistoryState): Promise<void>;
    onProjectOpened(listener: (result: OpenProjectResult) => void): () => void;
    onPreviewDiscardedByMain(
      listener: (event: PreviewDiscardedByMainEvent) => void,
    ): () => void;
    onSaveBeforeClose(listener: () => void): () => void;
    respondToClose(saved: boolean): Promise<void>;
  };
  chat: {
    load(): Promise<StoredChat | null>;
    save(chat: StoredChat): Promise<boolean>;
  };
  mcp: {
    status(): Promise<McpServerStatus>;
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
