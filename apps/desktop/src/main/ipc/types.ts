import type { BrowserWindow } from "electron";

import type { AgentService } from "../agent-service";
import type { MusicProviderId } from "../../shared/music-provider";
import type { ChatProviderService } from "../chat-provider-service";
import type { ChatStore } from "../chat-store";
import type { EditorMcpServer } from "../mcp/editor-mcp-server";
import type { RendererEditorToolBridge } from "../mcp/renderer-tool-bridge";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { GeminiSettingsService } from "../gemini-settings-service";
import type { MusicProviderRegistry } from "../music-providers";
import type { ProviderSelectionStore } from "../provider-selection-store";
import type { OpenAiSettingsService } from "../openai-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import type { MusicFinetuneService } from "../music-finetune-service";
import type { ProjectService } from "../project-service";
import type { SampleLibraryService } from "../sample-library-service";

export interface MainAppState {
  projectContentDirty: boolean;
  previewActive: boolean;
  /** Ignore renderer previewActive=true until discard sync or project open completes. */
  previewActiveSuppressed: boolean;
  dirtyProjectGeneration: number;
  dirtySequence: number;
  forceClose: boolean;
  menuCanUndo: boolean;
  menuCanRedo: boolean;
}

export interface RegisterIpcHandlersDeps {
  getMainWindow: () => BrowserWindow | null;
  appState: MainAppState;
  projectService: ProjectService;
  sampleLibrary: SampleLibraryService;
  settings: ElevenLabsSettingsService;
  geminiSettings: GeminiSettingsService;
  musicProviders: MusicProviderRegistry;
  musicProviderSelection: ProviderSelectionStore<MusicProviderId>;
  chatProvider: ChatProviderService;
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
