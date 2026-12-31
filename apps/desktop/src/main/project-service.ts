import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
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
import { BrowserWindow, dialog, net, shell } from "electron";

import {
  isAudioFileName,
  isMidiFileName,
} from "../shared/import-file-types";
import { SPLICE_ASSET_DIRECTORY } from "../shared/splice";
import { assertImportFileSize, MAX_IMPORT_FILE_BYTES } from "../shared/import-limits";
import { SONG_FORMATS, type SongFormat } from "../shared/song-formats";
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
import { assetUrl, DEFAULT_ASSET_HOST } from "../shared/asset-host";
import { EMPTY_PROJECT } from "@composer/song/empty";
import type { Project } from "@composer/song";
import type {
  AutosaveProjectResult,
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
  statReadableProjectAsset,
  writeProjectAsset,
} from "./project-asset-write";
import type { OpenFolder } from "./open-project-folders";
import { pathExists } from "./path-exists";
import type { RecentProjects } from "./recent-projects";
import {
  freeProjectDirectory,
  projectNameFromDirectory,
  type ProjectsFolder,
} from "./projects-folder";
import {
  keepProjectVersion,
  listProjectManualBackups,
  readProjectVersion,
  type ManualBackupEntry,
} from "./project-manual-backup";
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
  canResumeInSource,
  readRecoverySource,
  writeRecoverySource,
  type RecoverySource,
} from "./recovery-source";
import {
  cleanupStalePreviewManifest,
  migratePreviewManifest,
  rejectPreviewManifestAssets,
  removePreviewManifest,
  scanStaleWorkingProjectManifests,
  writePreviewManifest,
} from "./preview-manifest";
import { parseSyncPreviewManifestInput } from "./ipc/ipc-utils";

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

export class StaleImportError extends Error {
  constructor(message = "Import was cancelled because the project changed.") {
    super(message);
    this.name = "StaleImportError";
  }
}

export class ProjectOpenElsewhereError extends Error {
  constructor() {
    super("That project is open in another window. Close it there first, or pick another folder.");
    this.name = "ProjectOpenElsewhereError";
  }
}

function stalePreviewTotals(
  removedAssetCount: number,
): Pick<ProjectSessionResult, "discardedStalePreview" | "stalePreviewAssetsRemoved"> {
  return {
    discardedStalePreview: removedAssetCount > 0,
    stalePreviewAssetsRemoved: removedAssetCount,
  };
}

export interface AutosaveOutcome extends AutosaveProjectResult {
  /** Whether an older version was kept on the way. */
  hasNewVersion: boolean;
}

export interface ProjectServiceOptions {
  /** Where the copy for after a crash goes. No other window may use it. */
  recoveryDirectory: string;
  recentProjects: RecentProjects;
  openFolder: OpenFolder;
  /** What the window's asset addresses start with. */
  assetHost?: string;
}

/** The project of one window. */
export class ProjectService {
  private currentProjectDirectory: string | null = null;
  private lastExportPath: string | null = null;
  private assetRoot: string;
  private readonly recoveryDirectory: string;
  private readonly recentProjects: RecentProjects;
  private readonly openFolder: OpenFolder;
  private readonly assetHost: string;
  private projectGeneration = 1;
  private viewState = DEFAULT_PROJECT_VIEW_STATE;
  private operationTail: Promise<void> = Promise.resolve();
  private readonly stagedAssetRoots = new Map<string, string>();
  private previewManifestSyncToken = 0;
  private previewClosePromptOpen = false;
  private pendingBootstrapSession: ProjectSessionResult | null = null;
  /** The offer in progress, so calls at the same time share one recovery dialog. */
  private recoveryOffer: Promise<OpenProjectResult | null> | null = null;
  /** The person threw the open song's changes away, so a late autosave must not bring them back. */
  private areChangesDiscarded = false;
  /** The project folder whose song, as it was before this session's changes, is kept as a version. */
  private folderWithKeptStart: string | null = null;

  constructor(
    private readonly userDataDirectory: string,
    private readonly projectsFolder: ProjectsFolder,
    { recoveryDirectory, recentProjects, openFolder, assetHost = DEFAULT_ASSET_HOST }: ProjectServiceOptions,
  ) {
    this.assetRoot = path.join(
      userDataDirectory,
      "working-projects",
      randomUUID(),
    );
    this.recoveryDirectory = recoveryDirectory;
    this.recentProjects = recentProjects;
    this.openFolder = openFolder;
    this.assetHost = assetHost;
  }

  /**
   * Only the first window of a launch may clean up after earlier unsaved projects. Later on,
   * those can be open in other windows.
   */
  async initialize({ isFirst = true } = {}): Promise<ProjectSessionResult> {
    await mkdir(path.join(this.assetRoot, ASSETS_DIRECTORY), {
      recursive: true,
    });
    const removedFromOthers = isFirst
      ? await scanStaleWorkingProjectManifests(this.userDataDirectory, this.assetRoot)
      : 0;
    const removedHere = await cleanupStalePreviewManifest(
      this.assetRoot,
      new Set<string>(),
    );
    const session: ProjectSessionResult = {
      projectGeneration: this.projectGeneration,
      viewState: this.viewState,
      ...stalePreviewTotals(removedFromOthers + removedHere),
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

  private async cleanupPreviewManifestForProject(
    project: Project,
  ): Promise<number> {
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

  /**
   * Runs between other file operations, in the folder the open project works from, saved or not.
   * With a generation, it fails if another project has opened by the time it runs.
   */
  withProjectFolder<T>(task: (directory: string) => Promise<T>, projectGeneration?: number): Promise<T> {
    return this.enqueueOperation(async () => {
      if (projectGeneration !== undefined) this.assertCurrentGeneration(projectGeneration);
      return task(this.assetRoot);
    });
  }

  getCurrentProjectDirectory(): string | null {
    return this.currentProjectDirectory;
  }

  private bumpProjectGeneration(): number {
    this.projectGeneration += 1;
    this.areChangesDiscarded = false;
    this.folderWithKeptStart = null;
    return this.projectGeneration;
  }

  assertCurrentGeneration(projectGeneration: number): void {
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

  async getAssetResponse(requestUrl: string): Promise<Response> {
    try {
      const url = new URL(requestUrl);
      if (url.host !== this.assetHost) {
        return new Response("Not found", { status: 404 });
      }

      const { filePath } = await statReadableProjectAsset(
        this.assetRoot,
        decodeURIComponent(url.pathname.replace(/^\/+/, "")),
      );
      return await net.fetch(pathToFileURL(filePath).toString());
    } catch (error) {
      const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
      return isMissing
        ? new Response("Not found", { status: 404 })
        : new Response("Invalid asset URL", { status: 400 });
    }
  }

  async startNew(): Promise<ProjectSessionResult> {
    return this.enqueueOperation(async () => {
      const previousAssetRoot = this.assetRoot;
      await this.openFolder.take(null);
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
        ...stalePreviewTotals(cleanup),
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

  /** Brings the window forward that has the project open, if another one does. */
  async showElsewhere(filePath: string): Promise<boolean> {
    const other = await this.openFolder.findOther(path.dirname(filePath));
    other?.show();
    return other !== null;
  }

  /** Null if another window has the project open. That one comes to the front instead. */
  async openPath(filePath: string): Promise<OpenProjectResult | null> {
    const document = parseProjectFile(
      JSON.parse(await readFile(filePath, "utf8")) as unknown,
    );
    return this.enqueueOperation(async () => {
      const other = await this.openFolder.take(path.dirname(filePath));
      if (other) {
        other.show();
        return null;
      }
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
      await tidyUp(() => this.recentProjects.add(document.project.name, filePath));
      await tidyUp(() => this.clearRecovery());
      await tidyUp(() => this.cleanupWorkingRoot(previousAssetRoot));
      const cleanup = (await tidyUp(() =>
        this.cleanupPreviewManifestForProject(document.project),
      )) ?? 0;
      return {
        project: await deleteRemovedTakes(this.assetRoot, document.project),
        projectGeneration: generation,
        viewState: this.viewState,
        ...stalePreviewTotals(cleanup),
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
    return this.enqueueOperation(() => this.saveVersion(directory, project));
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
      if (await this.openFolder.takeAlso(targetDirectory)) throw new ProjectOpenElsewhereError();
      try {
        await this.copyAssets(oldAssetRoot, targetDirectory);
        await copyChatFiles(oldAssetRoot, targetDirectory);
      } catch (error) {
        await this.openFolder.take(this.currentProjectDirectory);
        throw error;
      }
      this.currentProjectDirectory = targetDirectory;
      this.assetRoot = targetDirectory;
      await this.openFolder.take(targetDirectory);
      this.migrateStagedAssets(
        this.projectGeneration,
        oldAssetRoot,
        targetDirectory,
      );
      await migratePreviewManifest(oldAssetRoot, targetDirectory);
      await this.writeViewState(targetDirectory);
      const saved = await this.saveVersion(targetDirectory, {
        ...project,
        name: projectNameFromDirectory(targetDirectory) || project.name,
      });
      await this.cleanupWorkingRoot(oldAssetRoot);
      return saved;
    });
  }

  /**
   * Saves changes into the project. A song that has none yet, or whose folder can't be
   * written to, gets a recovery copy instead, and the second case still fails.
   */
  async autosave(project: Project, projectGeneration: number): Promise<AutosaveOutcome> {
    return this.enqueueOperation(async () => {
      // A late autosave of the song that was open before must not land in this one.
      if (this.areChangesDiscarded || projectGeneration !== this.projectGeneration) {
        return { isInProject: false, hasNewVersion: false };
      }
      const directory = this.currentProjectDirectory;
      if (!directory) {
        await this.writeRecovery(project);
        return { isInProject: false, hasNewVersion: false };
      }
      try {
        // Without its song file, the folder was moved or deleted. Don't start a new one there.
        await access(path.join(directory, PROJECT_FILENAME));
        const hasNewVersion = await this.writeSong(directory, project);
        await this.clearRecovery();
        return { isInProject: true, hasNewVersion };
      } catch (error) {
        await this.writeRecovery(project).catch(console.error);
        throw error;
      }
    });
  }

  private async writeRecovery(project: Project): Promise<void> {
    if (!this.worksInRecovery()) {
      await writeRecoverySource(this.recoveryDirectory, {
        folder: this.assetRoot,
        isSaved: this.currentProjectDirectory !== null,
      });
    }
    await runRecoveryAutosave(project, this.assetRoot, this.recoveryDirectory);
    await this.writeViewState(this.recoveryDirectory);
  }

  /** Newest first. */
  async listVersions(): Promise<ManualBackupEntry[]> {
    const directory = this.currentProjectDirectory;
    return directory ? (await listProjectManualBackups(directory)).reverse() : [];
  }

  /** Reads an older version of the open project, and keeps the latest one to return to. */
  async readVersion(fileName: string): Promise<Project> {
    return this.enqueueOperation(async () => {
      const directory = this.currentProjectDirectory;
      if (!directory) throw new Error("The song has no project yet.");
      const project = await readProjectVersion(directory, fileName);
      await keepProjectVersion(directory);
      return project;
    });
  }

  /** For a song that is back to how it was saved, so that there is nothing to recover. */
  async dropRecovery(): Promise<void> {
    await this.enqueueOperation(() => this.clearRecovery());
  }

  /** For closing without saving. The next launch must not offer the discarded changes. */
  async discardChanges(): Promise<void> {
    this.areChangesDiscarded = true;
    await this.enqueueOperation(async () => {
      await clearRecoveryDirectory(this.recoveryDirectory);
      await this.cleanupWorkingRoot(this.assetRoot);
    });
  }

  /**
   * For a window that has closed. Requests that still run belong to no project any more. An empty
   * song leaves nothing behind, unless its changes were lost and the next launch can recover them.
   */
  async close({ hasLostChanges }: { hasLostChanges: boolean }): Promise<void> {
    await this.enqueueOperation(async () => {
      this.bumpProjectGeneration();
      await this.openFolder.take(null);
      if (!hasLostChanges) await this.cleanupWorkingRoot(this.assetRoot);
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
    const source = await readRecoverySource(this.recoveryDirectory);
    if (choice.response === 1) {
      await this.clearRecovery();
      if (source && path.resolve(source.folder) !== path.resolve(this.assetRoot)) {
        await this.cleanupWorkingRoot(source.folder);
      }
      return null;
    }

    const document = parseProjectFile(
      JSON.parse(await readFile(recoveryFile, "utf8")) as unknown,
    );
    return this.enqueueOperation(async () => {
      const resumed =
        source && (await this.canResume(source, document.project)) ? source : null;
      if (!resumed?.isSaved) await this.openFolder.take(null);
      this.currentProjectDirectory = resumed?.isSaved ? resumed.folder : null;
      this.assetRoot = resumed?.folder ?? this.recoveryDirectory;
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
        ...stalePreviewTotals(cleanup),
      };
    });
  }

  private async canResume(source: RecoverySource, project: Project): Promise<boolean> {
    // The person may have opened the project in another window before they answered.
    if (source.isSaved && (await this.openFolder.take(source.folder))) return false;
    return canResumeInSource(this.recoveryDirectory, source, project);
  }

  async confirmDiscard(
    parent: BrowserWindow,
    options?: ConfirmDiscardOptions,
  ): Promise<boolean> {
    const hasUnsavedContent = options?.hasUnsavedContent ?? true;
    const hasActivePreview = options?.hasActivePreview ?? false;
    const message =
      hasUnsavedContent && hasActivePreview
        ? "Discard the unsaved changes and what the assistant is adding to this project?"
        : hasActivePreview
          ? "Discard what the assistant is adding to this project?"
          : "Discard the unsaved changes to this project?";
    const detail =
      hasActivePreview && !hasUnsavedContent
        ? "The assistant is still working. Audio it has just made will be deleted."
        : hasActivePreview
          ? "The assistant is still working. Audio it has just made will be deleted too."
          : undefined;
    const result = await dialog.showMessageBox(parent, {
      type: "warning",
      title: hasActivePreview ? "Assistant still working" : "Unsaved changes",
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
        title: "Assistant still working",
        message:
          "Wait for the assistant to finish, or stop it in the chat, before closing.",
        detail:
          "Closing now would lose what it has just made.",
        buttons: ["OK"],
        defaultId: 0,
        cancelId: 0,
      });
    } finally {
      this.previewClosePromptOpen = false;
    }
  }

  /** Whether to close although music is still being made. */
  async promptMusicClose(parent: BrowserWindow): Promise<boolean> {
    const { response } = await dialog.showMessageBox(parent, {
      type: "warning",
      title: "Music still being made",
      message: "Close before the music is ready?",
      detail: "It won’t be in your song, and you may still pay for it.",
      buttons: ["Keep open", "Close anyway"],
      defaultId: 0,
      cancelId: 0,
    });
    return response === 1;
  }

  async promptClose(
    parent: BrowserWindow,
  ): Promise<"save" | "discard" | "cancel"> {
    const result = await dialog.showMessageBox(parent, {
      type: "warning",
      title: "Save changes?",
      message: "Do you want to save your changes before closing this project?",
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
    directory: typeof ASSETS_DIRECTORY | typeof SPLICE_ASSET_DIRECTORY = ASSETS_DIRECTORY,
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
    const relativePath = `${directory}/${filename}`;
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
        url: assetUrl(this.assetHost, relativePath),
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
    this.lastExportPath = result.filePath;
    return true;
  }

  async exportSong(
    parent: BrowserWindow,
    suggestedName: string,
    format: SongFormat,
    data: Uint8Array,
  ): Promise<boolean> {
    const { label } = SONG_FORMATS[format];
    const result = await dialog.showSaveDialog(parent, {
      title: `Export ${label}`,
      defaultPath: suggestedName,
      filters: [{ name: `${label} audio`, extensions: [format] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, data);
    this.lastExportPath = result.filePath;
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
      const filePath = path.join(directory, fileName);
      await writeFile(filePath, stem.data);
      this.lastExportPath = filePath;
    }
    return true;
  }

  /** The page can't name a path itself, so it can only ever show what was exported here. */
  showLastExport(): void {
    if (this.lastExportPath) shell.showItemInFolder(this.lastExportPath);
  }

  /** The way back from the open song, so never that song itself, nor one in another window. */
  async lastOther(): Promise<RecentProject | null> {
    for (const project of await this.recentProjects.list()) {
      const directory = path.dirname(project.filePath);
      if (directory === this.currentProjectDirectory) continue;
      if (!(await this.openFolder.findOther(directory))) return project;
    }
    return null;
  }

  /** The folder that holds the open project, or null if it isn't saved or is gone. */
  private async currentParentDirectory(): Promise<string | null> {
    if (!this.currentProjectDirectory) return null;
    const parent = path.dirname(this.currentProjectDirectory);
    return (await pathExists(parent)) ? parent : null;
  }

  /** For Save and Save As. The person can go back to what they saved. */
  private async saveVersion(
    directory: string,
    project: Project,
  ): Promise<SaveProjectResult> {
    await mkdir(path.join(directory, ASSETS_DIRECTORY), { recursive: true });
    await this.writeSong(directory, project);
    // The song itself is saved by now.
    await keepProjectVersion(directory).catch(console.error);
    await this.recentProjects
      .add(project.name, path.join(directory, PROJECT_FILENAME))
      .catch(console.error);
    await this.clearRecovery();
    return { saved: true, name: project.name };
  }

  /** Returns whether it kept the song that it replaced as a version, which only the first write does. */
  private async writeSong(directory: string, project: Project): Promise<boolean> {
    const isFirst = this.folderWithKeptStart !== directory;
    const hasNewVersion = isFirst && (await keepProjectVersion(directory));
    this.folderWithKeptStart = directory;
    await this.atomicWrite(
      path.join(directory, PROJECT_FILENAME),
      JSON.stringify(createProjectFile(project), null, 2),
    );
    return hasNewVersion;
  }

  private async writeViewState(directory: string): Promise<void> {
    await this.atomicWrite(
      path.join(directory, VIEW_STATE_FILENAME),
      JSON.stringify(this.viewState, null, 2),
    );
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

  /** Whether the open song was recovered without the folder it came from. */
  private worksInRecovery(): boolean {
    return path.resolve(this.assetRoot) === path.resolve(this.recoveryDirectory);
  }

  private async clearRecovery(): Promise<void> {
    if (this.worksInRecovery()) return;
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
