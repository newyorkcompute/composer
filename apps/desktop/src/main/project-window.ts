import { dialog, type BrowserWindow, type WebContents } from "electron";

import { IPC_CHANNELS } from "../shared/ipc";
import type { AgentService } from "./agent-service";
import type { AudioListeningService } from "./audio-listening-service";
import type { ChatStore } from "./chat-store";
import type { DictationService } from "./dictation-service";
import { RendererEditorToolBridge } from "./mcp/renderer-tool-bridge";
import type { MusicProviderRegistry } from "./music-providers";
import type { NativeEngineService } from "./native-engine-service";
import { PageAnswer, PendingChanges } from "./pending-changes";
import type { ProjectService } from "./project-service";

/** What a window's page has told about its song. */
export interface ProjectWindowState {
  projectContentDirty: boolean;
  previewActive: boolean;
  /** Ignore renderer previewActive=true until discard sync or project open completes. */
  previewActiveSuppressed: boolean;
  dirtyProjectGeneration: number;
  dirtySequence: number;
  /** Its changes are dealt with, so it may close. */
  forceClose: boolean;
  menuCanUndo: boolean;
  menuCanRedo: boolean;
}

export function createProjectWindowState(): ProjectWindowState {
  return {
    projectContentDirty: false,
    previewActive: false,
    previewActiveSuppressed: false,
    dirtyProjectGeneration: 0,
    dirtySequence: 0,
    forceClose: false,
    menuCanUndo: false,
    menuCanRedo: false,
  };
}

/** What works on one song, or reports what it cost. No two windows share these. */
export interface ProjectServices {
  projectService: ProjectService;
  chatStore: ChatStore;
  nativeEngine: NativeEngineService;
  agentService: AgentService;
  musicProviders: MusicProviderRegistry;
  audioListening: AudioListeningService;
  dictation: DictationService;
}

/** One window, with the one project that is open in it. */
export class ProjectWindow {
  readonly state = createProjectWindowState();
  readonly webContents: WebContents;
  readonly pendingChanges = new PendingChanges((requestId) =>
    this.send(IPC_CHANNELS.requestAutosave, requestId),
  );
  /** Asks the page to save the song before the window closes, which can take a file dialog. */
  readonly saveBeforeClose = new PageAnswer(() => this.send(IPC_CHANNELS.requestSaveBeforeClose));
  /** The requests for music that are not answered yet. Closing the window loses what they make. */
  readonly musicRequests = new Set<string>();
  readonly toolBridge = new RendererEditorToolBridge({
    getTarget: () => (this.isClosed ? null : this.webContents),
  });

  constructor(
    /** Counts from 1. A closed window's number is used again. */
    readonly number: number,
    readonly browserWindow: BrowserWindow,
    readonly services: ProjectServices,
  ) {
    // A closed BrowserWindow no longer gives it.
    this.webContents = browserWindow.webContents;
  }

  get isClosed(): boolean {
    return this.browserWindow.isDestroyed();
  }

  send(channel: string, ...payload: unknown[]): void {
    if (!this.isClosed) this.webContents.send(channel, ...payload);
  }

  async showError(title: string, detail: string): Promise<void> {
    if (this.isClosed) return;
    await dialog.showMessageBox(this.browserWindow, { type: "error", title, message: title, detail });
  }

  hide(): void {
    if (!this.isClosed) this.browserWindow.hide();
  }

  show(): void {
    if (this.isClosed) return;
    if (this.browserWindow.isMinimized()) this.browserWindow.restore();
    this.browserWindow.show();
    this.browserWindow.focus();
  }
}
