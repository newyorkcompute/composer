import type { BrowserWindow } from "electron";

import type { AgentService } from "../agent-service";
import type { AceMusicSettingsService } from "../ace-music-settings-service";
import type { AnthropicSettingsService } from "../anthropic-settings-service";
import type { AppearanceSetting } from "../appearance-setting";
import type { AppUpdates } from "../app-updates";
import type { ChatProviderService } from "../chat-provider-service";
import type { AudioListeningService } from "../audio-listening-service";
import type { ChatGptPlan } from "../chatgpt-plan";
import type { ChatStore } from "../chat-store";
import type { ComposerAccount } from "../composer-account";
import type { DictationService } from "../dictation-service";
import type { FeedbackService } from "../feedback-service";
import type { EditorMcpServer } from "../mcp/editor-mcp-server";
import type { RendererEditorToolBridge } from "../mcp/renderer-tool-bridge";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { GeneratedLibrary } from "../generated-library";
import type { StemModelStore } from "../stem-model-store";
import type { GeminiSettingsService } from "../gemini-settings-service";
import type { MusicProviderRegistry } from "../music-providers";
import type { OpenAiSettingsService } from "../openai-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import type { MusicFinetuneService } from "../music-finetune-service";
import type { ComposerCredits } from "../composer-credits";
import type { NativeEngineService } from "../native-engine-service";
import type { ProjectsFolder } from "../projects-folder";
import type { PendingChanges } from "../pending-changes";
import type { ProjectService } from "../project-service";
import type { Reports } from "../reports";
import type { SampleLibraryService } from "../sample-library-service";
import type { SpliceService } from "../splice/splice-service";
import type { Welcome } from "../welcome";

export interface MainAppState {
  projectContentDirty: boolean;
  previewActive: boolean;
  /** Ignore renderer previewActive=true until discard sync or project open completes. */
  previewActiveSuppressed: boolean;
  dirtyProjectGeneration: number;
  dirtySequence: number;
  forceClose: boolean;
  /** Set while the window closes because Composer is quitting, for good or to start an update. */
  quitting: false | "quit" | "update";
  menuCanUndo: boolean;
  menuCanRedo: boolean;
}

export interface RegisterIpcHandlersDeps {
  getMainWindow: () => BrowserWindow | null;
  appState: MainAppState;
  account: ComposerAccount;
  chatGpt: ChatGptPlan;
  updates: AppUpdates;
  projectService: ProjectService;
  pendingChanges: PendingChanges;
  projectsFolder: ProjectsFolder;
  appearance: AppearanceSetting;
  welcome: Welcome;
  reports: Reports;
  nativeEngine: NativeEngineService;
  sampleLibrary: SampleLibraryService;
  splice: SpliceService;
  generatedLibrary: GeneratedLibrary;
  stemModel: StemModelStore;
  settings: ElevenLabsSettingsService;
  geminiSettings: GeminiSettingsService;
  aceMusicSettings: AceMusicSettingsService;
  anthropicSettings: AnthropicSettingsService;
  musicProviders: MusicProviderRegistry;
  chatProvider: ChatProviderService;
  credits: ComposerCredits;
  audioListening: AudioListeningService;
  dictation: DictationService;
  feedback: FeedbackService;
  openAiSettings: OpenAiSettingsService;
  finetuneService: MusicFinetuneService;
  finetuneSelection: MusicFinetuneSelectionService;
  agentService: AgentService;
  chatStore: ChatStore;
  mcpServer: EditorMcpServer;
  toolBridge: RendererEditorToolBridge;
  rebuildApplicationMenu: () => Promise<void>;
  dialogError: (title: string, detail: string) => Promise<void>;
  syncEditHistoryMenuState: () => void;
}
