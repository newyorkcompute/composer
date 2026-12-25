import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  cp,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BrowserWindow, dialog, net } from "electron";

import {
  isAudioFileName,
  isMidiFileName,
} from "../shared/import-file-types";
import { assertImportFileSize, MAX_IMPORT_FILE_BYTES } from "../shared/import-limits";
import {
  assertSupportedAudioBytes,
  assertSupportedMidiBytes,
} from "../shared/import-file-signatures";
import {
  createProjectFile,
  parseProjectFile,
} from "@composer/song/project-file";
import {
  DEFAULT_PROJECT_VIEW_STATE,
  type ProjectViewState,
} from "../shared/project-view-state";
import { EMPTY_PROJECT } from "@composer/song/empty";
import type { Project } from "@composer/song";
import type {
  ImportedAudioFile,
  ImportedMidiFile,
  OpenProjectResult,
  ProjectSessionResult,
  RecentProject,
  RejectPreviewManifestResult,
  SaveProjectResult,
  StemWavExport,
  ConfirmDiscardOptions,
} from "../shared/ipc";
import {
  assertRelativeAssetPath,
  deleteProjectAsset,
  readProjectAsset,
  writeProjectAsset,
} from "./project-asset-write";
import { pathExists } from "./path-exists";
import {
  freeProjectDirectory,
  projectNameFromDirectory,
  type ProjectsFolder,
} from "./projects-folder";
import { runManualSaveWithBackup } from "./project-manual-backup";
import { readProjectViewState, VIEW_STATE_FILENAME } from "./project-view-state";
import { copyChatFiles } from "./chat-store";
import { deleteRemovedTakes } from "./removed-take-cleanup";
import {
  collectReferencedAudioAssetPaths,
  ASSETS_DIRECTORY,
  clearRecoveryDirectory,
  PROJECT_FILENAME,
  runRecoveryAutosave,
} from "./recovery-autosave";
import {
  cleanupStalePreviewManifest,
  migratePreviewManifest,
  rejectPreviewManifestAssets,
  removePreviewManifest,
  scanStaleWorkingProjectManifests,
  writePreviewManifest,
} from "./preview-manifest";
import type { PreviewManifestCleanupResult } from "../shared/preview-manifest";
import { parseSyncPreviewManifestInput } from "./ipc/ipc-utils";

const MAX_RECENT_PROJECTS = 10;
/** More than are shown, so that unreachable ones don't crowd out the rest. */
const MAX_STORED_RECENT_PROJECTS = 30;

function safeFilename(filename: string): string {
  const extension = path.extname(filename);
  const stem =
    path
      .basename(filename, extension)
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      // Asset paths can't contain "..".
      .replace(/\.{2,}/g, ".")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "asset";
  return `${stem}-${randomUUID().slice(0, 8)}${extension.toLowerCase()}`;
}

function assertAssetPath(assetPath: string): string {
  return assertRelativeAssetPath(assetPath);
}

function assetUrl(relativePath: string): string {
  return `composer-asset://local/${relativePath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

export class StaleImportError extends Error {
  constructor(message = "Import was cancelled because the project changed.") {
    super(message);
    this.name = "StaleImportError";
  }
}

export class ProjectService {
  private currentProjectDirectory: string | null = null;
  private assetRoot: string;
  private readonly recoveryDirectory: string;
  private readonly recentFile: string;
  private projectGeneration = 1;
  private viewState = DEFAULT_PROJECT_VIEW_STATE;
  private operationTail: Promise<void> = Promise.resolve();
  private readonly stagedAssetRoots = new Map<string, string>();
  private previewManifestSyncToken = 0;
  private previewClosePromptOpen = false;
  private pendingBootstrapSession: ProjectSessionResult | null = null;
  /** The offer in progress, so calls at the same time share one recovery dialog. */
  private recoveryOffer: Promise<OpenProjectResult | null> | null = null;

  constructor(
    private readonly userDataDirectory: string,
    private readonly projectsFolder: ProjectsFolder,
  ) {
    this.assetRoot = path.join(
      userDataDirectory,
      "working-projects",
      randomUUID(),
    );
    this.recoveryDirectory = path.join(userDataDirectory, "recovery");
    this.recentFile = path.join(userDataDirectory, "recent-projects.json");
  }

  async initialize(): Promise<ProjectSessionResult> {
    await mkdir(path.join(this.assetRoot, ASSETS_DIRECTORY), {
      recursive: true,
    });
    const workingCleanup = await scanStaleWorkingProjectManifests(
      this.userDataDirectory,
      this.assetRoot,
    );
    const currentCleanup = await cleanupStalePreviewManifest(
      this.assetRoot,
      new Set<string>(),
    );
    const removedAssetCount =
      workingCleanup.removedAssetCount + currentCleanup.removedAssetCount;
    const session: ProjectSessionResult = {
      projectGeneration: this.projectGeneration,
      viewState: this.viewState,
      discardedStalePreview: removedAssetCount > 0,
      stalePreviewAssetsRemoved: removedAssetCount,
    };
    this.pendingBootstrapSession = session;
    return session;
  }

  getGeneration(): ProjectSessionResult {
    if (this.pendingBootstrapSession) {
      const session = this.pendingBootstrapSession;
      this.pendingBootstrapSession = null;
      return session;
    }
    return {
      projectGeneration: this.projectGeneration,
      viewState: this.viewState,
    };
  }

  private sessionCleanupTotals(
    ...results: Array<{ removedAssetCount: number }>
  ): Pick<ProjectSessionResult, "discardedStalePreview" | "stalePreviewAssetsRemoved"> {
    const removedAssetCount = results.reduce(
      (total, result) => total + result.removedAssetCount,
      0,
    );
    return {
      discardedStalePreview: removedAssetCount > 0,
      stalePreviewAssetsRemoved: removedAssetCount,
    };
  }

  private async cleanupPreviewManifestForProject(
    project: Project,
  ): Promise<PreviewManifestCleanupResult> {
    return cleanupStalePreviewManifest(
      this.assetRoot,
      new Set(collectReferencedAudioAssetPaths(project)),
    );
  }

  async syncPreviewManifest(
    manifestInput: unknown,
    syncToken: number,
  ): Promise<void> {
    if (syncToken <= this.previewManifestSyncToken) return;
    const manifest = parseSyncPreviewManifestInput(manifestInput);
    if (manifest.projectGeneration !== this.projectGeneration) return;
    await this.enqueueOperation(async () => {
      if (syncToken <= this.previewManifestSyncToken) return;
      if (manifest.projectGeneration !== this.projectGeneration) return;
      this.previewManifestSyncToken = syncToken;
      if (manifest.assets.length === 0) {
        await removePreviewManifest(this.assetRoot);
        return;
      }
      await writePreviewManifest(this.assetRoot, manifest);
    });
  }

  async clearPreviewManifest(syncToken: number): Promise<void> {
    if (syncToken <= this.previewManifestSyncToken) return;
    await this.enqueueOperation(async () => {
      if (syncToken <= this.previewManifestSyncToken) return;
      this.previewManifestSyncToken = syncToken;
      await removePreviewManifest(this.assetRoot);
    });
  }

  async rejectPreviewManifest(
    projectGeneration: number,
  ): Promise<RejectPreviewManifestResult> {
    return this.enqueueOperation(async () => {
      const result = await rejectPreviewManifestAssets(
        this.assetRoot,
        projectGeneration,
      );
      for (const assetPath of result.deleted) {
        this.stagedAssetRoots.delete(
          this.stagedAssetKey(projectGeneration, assetPath),
        );
      }
      return result;
    });
  }

  /** Runs between other file operations, in the folder the open project works from, saved or not. */
  withProjectFolder<T>(task: (directory: string) => Promise<T>): Promise<T> {
    return this.enqueueOperation(() => task(this.assetRoot));
  }

  getCurrentProjectDirectory(): string | null {
    return this.currentProjectDirectory;
  }

  private bumpProjectGeneration(): number {
    this.projectGeneration += 1;
    return this.projectGeneration;
  }

  private assertCurrentGeneration(projectGeneration: number): void {
    if (projectGeneration !== this.projectGeneration) {
      throw new StaleImportError();
    }
  }

  private enqueueOperation<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationTail.then(operation, operation);
    this.operationTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private stagedAssetKey(
    projectGeneration: number,
    assetPath: string,
  ): string {
    return `${projectGeneration}:${assetPath}`;
  }

  private migrateStagedAssets(
    projectGeneration: number,
    oldRoot: string,
    newRoot: string,
  ): void {
    const prefix = `${projectGeneration}:`;
    for (const [key, root] of this.stagedAssetRoots) {
      if (key.startsWith(prefix) && path.resolve(root) === path.resolve(oldRoot)) {
        this.stagedAssetRoots.set(key, newRoot);
      }
    }
  }

  getAssetResponse(requestUrl: string): Promise<Response> | Response {
    try {
      const url = new URL(requestUrl);
      if (url.host !== "local") {
        return new Response("Not found", { status: 404 });
      }

      const relativePath = assertAssetPath(
        decodeURIComponent(url.pathname.replace(/^\/+/, "")),
      );
      const filePath = path.resolve(this.assetRoot, relativePath);
      const relative = path.relative(this.assetRoot, filePath);
      if (
        !relative ||
        relative.startsWith("..") ||
        path.isAbsolute(relative)
      ) {
        return new Response("Invalid asset path", { status: 400 });
      }
      return net.fetch(pathToFileURL(filePath).toString());
    } catch {
      return new Response("Invalid asset URL", { status: 400 });
    }
  }

  async startNew(): Promise<ProjectSessionResult> {
    return this.enqueueOperation(async () => {
      const previousAssetRoot = this.assetRoot;
      this.currentProjectDirectory = null;
      this.viewState = DEFAULT_PROJECT_VIEW_STATE;
      this.assetRoot = path.join(
        this.userDataDirectory,
        "working-projects",
        randomUUID(),
      );
      await mkdir(path.join(this.assetRoot, ASSETS_DIRECTORY), {
        recursive: true,
      });
      await this.clearRecovery();
      await this.cleanupWorkingRoot(previousAssetRoot);
      const generation = this.bumpProjectGeneration();
      const cleanup = await cleanupStalePreviewManifest(
        this.assetRoot,
        new Set<string>(),
      );
      return {
        projectGeneration: generation,
        viewState: this.viewState,
        ...this.sessionCleanupTotals(cleanup),
      };
    });
  }

  async open(parent: BrowserWindow): Promise<OpenProjectResult | null> {
    const folder =
      (await this.currentParentDirectory()) ??
      (await this.projectsFolder.getStatus()).path;
    const result = await dialog.showOpenDialog(parent, {
      title: "Open Composer project",
      // Without a path, the system starts where the user last opened something.
      ...((await pathExists(folder)) && { defaultPath: folder }),
      message: `Choose a project folder containing ${PROJECT_FILENAME}.`,
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;

    return this.openPath(
      path.join(result.filePaths[0], PROJECT_FILENAME),
    );
  }

  async openPath(filePath: string): Promise<OpenProjectResult> {
    const document = parseProjectFile(
      JSON.parse(await readFile(filePath, "utf8")) as unknown,
    );
    return this.enqueueOperation(async () => {
      const previousAssetRoot = this.assetRoot;
      this.currentProjectDirectory = path.dirname(filePath);
      this.assetRoot = this.currentProjectDirectory;
      this.viewState = await readProjectViewState(this.assetRoot);
      const generation = this.bumpProjectGeneration();
      // From here on the project is open. If tidying up threw, the window would keep the old
      // song, and the next save would write it over this project.
      const tidyUp = async <T>(task: () => Promise<T>): Promise<T | undefined> => {
        try {
          return await task();
        } catch (error) {
          console.error("Could not tidy up after opening a project:", error);
        }
      };
      await tidyUp(() => this.addRecent(document.project.name, filePath));
      await tidyUp(() => this.clearRecovery());
      await tidyUp(() => this.cleanupWorkingRoot(previousAssetRoot));
      const cleanup = (await tidyUp(() =>
        this.cleanupPreviewManifestForProject(document.project),
      )) ?? { discardedStalePreview: false, removedAssetCount: 0 };
      return {
        project: await deleteRemovedTakes(this.assetRoot, document.project),
        projectGeneration: generation,
        viewState: this.viewState,
        ...this.sessionCleanupTotals(cleanup),
      };
    });
  }

  async save(
    parent: BrowserWindow,
    project: Project,
  ): Promise<SaveProjectResult | null> {
    const directory = this.currentProjectDirectory;
    if (!directory) {
      return this.saveAs(parent, project);
    }
    return this.enqueueOperation(() => this.writeProject(directory, project));
  }

  async saveAs(
    parent: BrowserWindow,
    project: Project,
  ): Promise<SaveProjectResult | null> {
    const folder =
      (await this.currentParentDirectory()) ?? (await this.projectsFolder.prepare());
    const result = await dialog.showSaveDialog(parent, {
      title: "Save Composer project",
      defaultPath: await freeProjectDirectory(folder, project.name),
      buttonLabel: "Save Project",
    });
    if (result.canceled || !result.filePath) return null;

    return this.enqueueOperation(async () => {
      const targetDirectory = result.filePath!;
      const oldAssetRoot = this.assetRoot;
      await mkdir(targetDirectory, { recursive: true });
      await this.copyAssets(oldAssetRoot, targetDirectory);
      await copyChatFiles(oldAssetRoot, targetDirectory);
      this.currentProjectDirectory = targetDirectory;
      this.assetRoot = targetDirectory;
      this.migrateStagedAssets(
        this.projectGeneration,
        oldAssetRoot,
        targetDirectory,
      );
      await migratePreviewManifest(oldAssetRoot, targetDirectory);
      await this.writeViewState(targetDirectory);
      const saved = await this.writeProject(targetDirectory, {
        ...project,
        name: projectNameFromDirectory(targetDirectory) || project.name,
      });
      await this.cleanupWorkingRoot(oldAssetRoot);
      return saved;
    });
  }

  async autosave(project: Project): Promise<void> {
    await this.enqueueOperation(async () => {
      await runRecoveryAutosave(project, this.assetRoot, this.recoveryDirectory);
      await this.writeViewState(this.recoveryDirectory);
    });
  }

  /** Saved right away, because it isn't part of the project's unsaved changes. */
  async setViewState(
    viewState: ProjectViewState,
    projectGeneration: number,
  ): Promise<void> {
    await this.enqueueOperation(async () => {
      if (projectGeneration !== this.projectGeneration) return;
      this.viewState = viewState;
      await this.writeViewState(this.assetRoot);
      if (await pathExists(path.join(this.recoveryDirectory, PROJECT_FILENAME))) {
        await this.writeViewState(this.recoveryDirectory);
      }
    });
  }

  /**
   * What a page that just loaded should show: recovered work, or else the song
   * that is already open. A reloaded page starts empty, and saving that would
   * overwrite the open song.
   */
  async loadRecovery(parent: BrowserWindow): Promise<OpenProjectResult | null> {
    this.recoveryOffer ??= this.offerRecoveryOnce(parent)
      .then((recovered) => recovered ?? this.reopenCurrentProject())
      .finally(() => {
        this.recoveryOffer = null;
      });
    return this.recoveryOffer;
  }

  private async reopenCurrentProject(): Promise<OpenProjectResult | null> {
    const directory = this.currentProjectDirectory;
    if (!directory) return null;
    try {
      return await this.openPath(path.join(directory, PROJECT_FILENAME));
    } catch (error) {
      console.error("Could not reopen the Composer project:", error);
      return { ...(await this.startNew()), project: EMPTY_PROJECT };
    }
  }

  private async offerRecoveryOnce(
    parent: BrowserWindow,
  ): Promise<OpenProjectResult | null> {
    const recoveryFile = path.join(
      this.recoveryDirectory,
      PROJECT_FILENAME,
    );
    if (!(await pathExists(recoveryFile))) return null;

    const choice = await dialog.showMessageBox(parent, {
      type: "question",
      title: "Recover Composer project?",
      message: "Composer found an autosaved project from an earlier session.",
      detail: "Restore it now, or discard the recovery data.",
      buttons: ["Restore", "Discard"],
      defaultId: 0,
      cancelId: 1,
    });
    if (choice.response === 1) {
      await this.clearRecovery();
      return null;
    }

    const document = parseProjectFile(
      JSON.parse(await readFile(recoveryFile, "utf8")) as unknown,
    );
    return this.enqueueOperation(async () => {
      this.currentProjectDirectory = null;
      this.assetRoot = this.recoveryDirectory;
      this.viewState = await readProjectViewState(this.assetRoot);
      const generation = this.bumpProjectGeneration();
      const cleanup = await this.cleanupPreviewManifestForProject(
        document.project,
      );
      return {
        project: document.project,
        isUnsaved: true,
        projectGeneration: generation,
        viewState: this.viewState,
        ...this.sessionCleanupTotals(cleanup),
      };
    });
  }

  async confirmDiscard(
    parent: BrowserWindow,
    options?: ConfirmDiscardOptions,
  ): Promise<boolean> {
    const hasUnsavedContent = options?.hasUnsavedContent ?? true;
    const hasActivePreview = options?.hasActivePreview ?? false;
    const message =
      hasUnsavedContent && hasActivePreview
        ? "Discard the unsaved project changes and reject the active preview?"
        : hasActivePreview
          ? "Reject the active preview and discard its staged audio?"
          : "Discard the unsaved changes to this project?";
    const detail =
      hasActivePreview && !hasUnsavedContent
        ? "This removes staged preview audio that has not been applied to the project."
        : hasActivePreview
          ? "Committed edits and staged preview audio will be discarded."
          : undefined;
    const result = await dialog.showMessageBox(parent, {
      type: "warning",
      title: hasActivePreview ? "Discard preview?" : "Unsaved changes",
      message,
      detail,
      buttons: ["Cancel", "Discard"],
      defaultId: 0,
      cancelId: 0,
    });
    if (result.response !== 1) return false;
    if (hasActivePreview) {
      await this.rejectPreviewManifest(
        options?.projectGeneration ?? this.projectGeneration,
      );
    }
    return true;
  }

  async promptPreviewClose(parent: BrowserWindow): Promise<void> {
    if (this.previewClosePromptOpen) return;
    this.previewClosePromptOpen = true;
    try {
      await dialog.showMessageBox(parent, {
        type: "warning",
        title: "Unapplied preview",
        message:
          "Apply or reject the active preview in Composer before closing.",
        detail:
          "Closing would discard staged preview audio. Use the preview banner or Composer panel to commit or reject your changes.",
        buttons: ["OK"],
        defaultId: 0,
        cancelId: 0,
      });
    } finally {
      this.previewClosePromptOpen = false;
    }
  }

  async promptClose(
    parent: BrowserWindow,
  ): Promise<"save" | "discard" | "cancel"> {
    const result = await dialog.showMessageBox(parent, {
      type: "warning",
      title: "Save changes?",
      message: "Do you want to save your changes before closing Composer?",
      buttons: ["Save", "Cancel", "Discard"],
      defaultId: 0,
      cancelId: 1,
    });
    return result.response === 0
      ? "save"
      : result.response === 2
        ? "discard"
        : "cancel";
  }

  async importMidiFromPath(filePath: string): Promise<ImportedMidiFile> {
    if (!isMidiFileName(filePath)) {
      throw new Error(
        "Unsupported file type. Expected a MIDI file (.mid or .midi).",
      );
    }
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      throw new Error("MIDI import path is not a regular file.");
    }
    assertImportFileSize(fileStat.size, path.basename(filePath));
    const data = new Uint8Array(await readFile(filePath));
    assertImportFileSize(data.byteLength, path.basename(filePath));
    assertSupportedMidiBytes(data, path.basename(filePath));
    return {
      name: path.basename(filePath),
      data,
    };
  }

  async importAudioFromPath(filePath: string): Promise<ImportedAudioFile> {
    if (!isAudioFileName(filePath)) {
      throw new Error(
        "Unsupported file type. Expected an audio file (wav, aif, aiff, mp3, m4a, flac, ogg).",
      );
    }
    const originalName = path.basename(filePath);
    const projectGeneration = this.projectGeneration;
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      throw new Error("Audio import path is not a regular file.");
    }
    assertImportFileSize(fileStat.size, originalName);
    const data = new Uint8Array(await readFile(filePath));
    return this.importAudioFromBytes(originalName, data, projectGeneration);
  }

  async importAudioFromBytes(
    originalName: string,
    data: Uint8Array,
    projectGeneration: number,
  ): Promise<ImportedAudioFile> {
    if (!isAudioFileName(originalName)) {
      throw new Error(
        "Unsupported file type. Expected an audio file (wav, aif, aiff, mp3, m4a, flac, ogg).",
      );
    }
    if (!(data instanceof Uint8Array) || data.byteLength === 0) {
      throw new Error("Audio file data is empty or invalid.");
    }
    assertImportFileSize(data.byteLength, originalName);
    assertSupportedAudioBytes(data, originalName);

    const filename = safeFilename(path.basename(originalName));
    const relativePath = `${ASSETS_DIRECTORY}/${filename}`;
    return this.enqueueOperation(async () => {
      this.assertCurrentGeneration(projectGeneration);
      const originatingRoot = this.assetRoot;
      await writeProjectAsset(originatingRoot, relativePath, data);
      this.stagedAssetRoots.set(
        this.stagedAssetKey(projectGeneration, relativePath),
        originatingRoot,
      );
      return {
        name: path.basename(originalName),
        assetPath: relativePath,
        url: assetUrl(relativePath),
      };
    });
  }

  async deleteStagedAsset(
    assetPath: string,
    projectGeneration: number,
  ): Promise<void> {
    const normalized = assertRelativeAssetPath(assetPath);
    await this.enqueueOperation(async () => {
      const key = this.stagedAssetKey(projectGeneration, normalized);
      const originatingRoot = this.stagedAssetRoots.get(key);
      if (!originatingRoot) return;
      await deleteProjectAsset(originatingRoot, normalized);
      this.stagedAssetRoots.delete(key);
    });
  }

  async readProjectAssetBytes(
    assetPath: string,
    projectGeneration: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const normalized = assertAssetPath(assetPath);
    return this.enqueueOperation(async () => {
      this.assertCurrentGeneration(projectGeneration);
      return readProjectAsset(
        this.assetRoot,
        normalized,
        MAX_IMPORT_FILE_BYTES,
        signal,
      );
    });
  }

  async importMidi(parent: BrowserWindow): Promise<ImportedMidiFile | null> {
    const result = await dialog.showOpenDialog(parent, {
      title: "Import MIDI",
      properties: ["openFile"],
      filters: [{ name: "MIDI files", extensions: ["mid", "midi"] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return this.importMidiFromPath(result.filePaths[0]);
  }

  async importAudio(parent: BrowserWindow): Promise<ImportedAudioFile | null> {
    const result = await dialog.showOpenDialog(parent, {
      title: "Import audio",
      properties: ["openFile"],
      filters: [
        {
          name: "Audio files",
          extensions: ["wav", "aif", "aiff", "mp3", "m4a", "flac", "ogg"],
        },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return this.importAudioFromPath(result.filePaths[0]);
  }

  async exportMidi(
    parent: BrowserWindow,
    suggestedName: string,
    data: Uint8Array,
  ): Promise<boolean> {
    const result = await dialog.showSaveDialog(parent, {
      title: "Export MIDI",
      defaultPath: suggestedName,
      filters: [{ name: "MIDI file", extensions: ["mid"] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, data);
    return true;
  }

  async exportWav(
    parent: BrowserWindow,
    suggestedName: string,
    data: Uint8Array,
  ): Promise<boolean> {
    const result = await dialog.showSaveDialog(parent, {
      title: "Export WAV",
      defaultPath: suggestedName,
      filters: [{ name: "WAV audio", extensions: ["wav"] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, data);
    return true;
  }

  async exportWavStems(
    parent: BrowserWindow,
    stems: readonly StemWavExport[],
  ): Promise<boolean> {
    const result = await dialog.showOpenDialog(parent, {
      title: "Export stems",
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return false;

    const directory = result.filePaths[0];
    for (const stem of stems) {
      const fileName = path.basename(stem.fileName);
      if (fileName.length < 1 || fileName === "." || fileName === "..") {
        throw new Error("Invalid stem file name.");
      }
      await writeFile(path.join(directory, fileName), stem.data);
    }
    return true;
  }

  async recent(): Promise<RecentProject[]> {
    const projects = await this.storedRecent();
    const availability = await Promise.all(
      projects.map((project) => pathExists(project.filePath)),
    );
    return projects.filter((_, index) => availability[index]).slice(0, MAX_RECENT_PROJECTS);
  }

  /** Includes projects that can't be reached now, such as those on an unplugged drive. */
  private async storedRecent(): Promise<RecentProject[]> {
    try {
      const value = JSON.parse(await readFile(this.recentFile, "utf8")) as unknown;
      if (!Array.isArray(value)) return [];
      return value.filter(
        (item): item is RecentProject =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as RecentProject).name === "string" &&
          typeof (item as RecentProject).filePath === "string" &&
          typeof (item as RecentProject).openedAt === "string",
      );
    } catch {
      return [];
    }
  }

  /** The folder that holds the open project, or null if it isn't saved or is gone. */
  private async currentParentDirectory(): Promise<string | null> {
    if (!this.currentProjectDirectory) return null;
    const parent = path.dirname(this.currentProjectDirectory);
    return (await pathExists(parent)) ? parent : null;
  }

  private async writeProject(
    directory: string,
    project: Project,
  ): Promise<SaveProjectResult> {
    await mkdir(path.join(directory, ASSETS_DIRECTORY), { recursive: true });
    const filePath = path.join(directory, PROJECT_FILENAME);
    const contents = JSON.stringify(createProjectFile(project), null, 2);
    await runManualSaveWithBackup(directory, contents, {
      writeProjectDocument: (projectPath, projectContents) =>
        this.atomicWrite(projectPath, projectContents),
    });
    await this.addRecent(project.name, filePath);
    await this.clearRecovery();
    return { saved: true, name: project.name };
  }

  private async writeViewState(directory: string): Promise<void> {
    await this.atomicWrite(
      path.join(directory, VIEW_STATE_FILENAME),
      JSON.stringify(this.viewState, null, 2),
    );
  }

  private async addRecent(name: string, filePath: string): Promise<void> {
    const previous = await this.storedRecent();
    const next = [
      { name, filePath, openedAt: new Date().toISOString() },
      ...previous.filter((item) => item.filePath !== filePath),
    ].slice(0, MAX_STORED_RECENT_PROJECTS);
    await mkdir(path.dirname(this.recentFile), { recursive: true });
    await this.atomicWrite(this.recentFile, JSON.stringify(next, null, 2));
  }

  private async copyAssets(sourceRoot: string, targetRoot: string): Promise<void> {
    const source = path.join(sourceRoot, ASSETS_DIRECTORY);
    const target = path.join(targetRoot, ASSETS_DIRECTORY);
    if (path.resolve(source) === path.resolve(target)) return;
    await mkdir(target, { recursive: true });
    if (await pathExists(source)) {
      await cp(source, target, {
        recursive: true,
        force: true,
        // Shares the audio's storage where the disk can.
        mode: constants.COPYFILE_FICLONE,
      });
    }
  }

  private async atomicWrite(filePath: string, contents: string): Promise<void> {
    const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, contents, "utf8");
    await rename(temporaryPath, filePath);
  }

  private async clearRecovery(): Promise<void> {
    if (path.resolve(this.assetRoot) === path.resolve(this.recoveryDirectory)) {
      return;
    }
    await clearRecoveryDirectory(this.recoveryDirectory);
  }

  private async cleanupWorkingRoot(candidate: string): Promise<void> {
    const workingRoot = path.join(this.userDataDirectory, "working-projects");
    const relative = path.relative(workingRoot, candidate);
    if (
      relative &&
      !relative.startsWith("..") &&
      !path.isAbsolute(relative)
    ) {
      await rm(candidate, { recursive: true, force: true });
    }
  }
}
