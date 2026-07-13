import { randomUUID } from "node:crypto";
import {
  access,
  cp,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BrowserWindow, dialog, net } from "electron";

import {
  isAudioFileName,
  isMidiFileName,
} from "../shared/import-file-types";
import {
  createProjectFile,
  parseProjectFile,
} from "../shared/project-file";
import type { Project } from "../renderer/lib/project";
import type {
  ImportedAudioFile,
  ImportedMidiFile,
  OpenProjectResult,
  RecentProject,
  SaveProjectResult,
} from "../shared/ipc";

const PROJECT_FILENAME = "project.composer";
const ASSETS_DIRECTORY = "assets";

function safeFilename(filename: string): string {
  const extension = path.extname(filename).toLowerCase();
  const stem =
    path
      .basename(filename, extension)
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "asset";
  return `${stem}-${randomUUID().slice(0, 8)}${extension}`;
}

function projectDirectoryName(name: string): string {
  const normalized =
    name
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "untitled";
  return `${normalized}.composer-project`;
}

function assertAssetPath(assetPath: string): string {
  const normalized = assetPath.replaceAll("\\", "/");
  if (
    !normalized.startsWith(`${ASSETS_DIRECTORY}/`) ||
    normalized.includes("..") ||
    path.posix.isAbsolute(normalized) ||
    /^[a-z][a-z0-9+.-]*:/i.test(normalized)
  ) {
    throw new Error("Audio asset path must stay inside the project assets directory.");
  }
  return normalized;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export class ProjectService {
  private currentProjectDirectory: string | null = null;
  private assetRoot: string;
  private readonly recoveryDirectory: string;
  private readonly recentFile: string;

  constructor(private readonly userDataDirectory: string) {
    this.assetRoot = path.join(
      userDataDirectory,
      "working-projects",
      randomUUID(),
    );
    this.recoveryDirectory = path.join(userDataDirectory, "recovery");
    this.recentFile = path.join(userDataDirectory, "recent-projects.json");
  }

  async initialize(): Promise<void> {
    await mkdir(path.join(this.assetRoot, ASSETS_DIRECTORY), {
      recursive: true,
    });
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

  async startNew(): Promise<void> {
    const previousAssetRoot = this.assetRoot;
    this.currentProjectDirectory = null;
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
  }

  async open(parent: BrowserWindow): Promise<OpenProjectResult | null> {
    const result = await dialog.showOpenDialog(parent, {
      title: "Open Composer project",
      message: `Choose a project folder containing ${PROJECT_FILENAME}.`,
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;

    return this.openPath(
      path.join(result.filePaths[0], PROJECT_FILENAME),
    );
  }

  async openPath(filePath: string): Promise<OpenProjectResult> {
    const previousAssetRoot = this.assetRoot;
    const document = parseProjectFile(
      JSON.parse(await readFile(filePath, "utf8")) as unknown,
    );
    this.currentProjectDirectory = path.dirname(filePath);
    this.assetRoot = this.currentProjectDirectory;
    await this.addRecent(document.project.name, filePath);
    await this.clearRecovery();
    await this.cleanupWorkingRoot(previousAssetRoot);
    return { project: document.project };
  }

  async save(
    parent: BrowserWindow,
    project: Project,
  ): Promise<SaveProjectResult | null> {
    if (!this.currentProjectDirectory) {
      return this.saveAs(parent, project);
    }
    return this.writeProject(this.currentProjectDirectory, project);
  }

  async saveAs(
    parent: BrowserWindow,
    project: Project,
  ): Promise<SaveProjectResult | null> {
    const result = await dialog.showSaveDialog(parent, {
      title: "Save Composer project",
      defaultPath: projectDirectoryName(project.name),
      buttonLabel: "Save Project",
    });
    if (result.canceled || !result.filePath) return null;

    const targetDirectory = result.filePath;
    const oldAssetRoot = this.assetRoot;
    await mkdir(targetDirectory, { recursive: true });
    await this.copyAssets(oldAssetRoot, targetDirectory);
    this.currentProjectDirectory = targetDirectory;
    this.assetRoot = targetDirectory;
    const saved = await this.writeProject(targetDirectory, project);
    await this.cleanupWorkingRoot(oldAssetRoot);
    return saved;
  }

  async autosave(project: Project): Promise<void> {
    await mkdir(this.recoveryDirectory, { recursive: true });
    await this.copyAssets(this.assetRoot, this.recoveryDirectory);
    await this.atomicWrite(
      path.join(this.recoveryDirectory, PROJECT_FILENAME),
      JSON.stringify(createProjectFile(project), null, 2),
    );
  }

  async loadRecovery(parent: BrowserWindow): Promise<Project | null> {
    const recoveryFile = path.join(
      this.recoveryDirectory,
      PROJECT_FILENAME,
    );
    if (!(await exists(recoveryFile))) return null;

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
    this.currentProjectDirectory = null;
    this.assetRoot = this.recoveryDirectory;
    return document.project;
  }

  async confirmDiscard(parent: BrowserWindow): Promise<boolean> {
    const result = await dialog.showMessageBox(parent, {
      type: "warning",
      title: "Unsaved changes",
      message: "Discard the unsaved changes to this project?",
      buttons: ["Cancel", "Discard"],
      defaultId: 0,
      cancelId: 0,
    });
    return result.response === 1;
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
    return {
      name: path.basename(filePath),
      data: new Uint8Array(await readFile(filePath)),
    };
  }

  async importAudioFromPath(filePath: string): Promise<ImportedAudioFile> {
    if (!isAudioFileName(filePath)) {
      throw new Error(
        "Unsupported file type. Expected an audio file (wav, aif, aiff, mp3, m4a, flac, ogg).",
      );
    }
    if (!(await exists(filePath))) {
      throw new Error(`Audio file not found: ${path.basename(filePath)}`);
    }

    const originalName = path.basename(filePath);
    const data = new Uint8Array(await readFile(filePath));
    return this.importAudioFromBytes(originalName, data);
  }

  async importAudioFromBytes(
    originalName: string,
    data: Uint8Array,
  ): Promise<ImportedAudioFile> {
    if (!isAudioFileName(originalName)) {
      throw new Error(
        "Unsupported file type. Expected an audio file (wav, aif, aiff, mp3, m4a, flac, ogg).",
      );
    }
    if (!(data instanceof Uint8Array) || data.byteLength === 0) {
      throw new Error("Audio file data is empty or invalid.");
    }

    const filename = safeFilename(path.basename(originalName));
    const relativePath = `${ASSETS_DIRECTORY}/${filename}`;
    const targetPath = path.join(this.assetRoot, relativePath);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, data);
    return {
      name: path.basename(originalName),
      assetPath: relativePath,
      url: `composer-asset://local/${relativePath
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`,
    };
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

  async recent(): Promise<RecentProject[]> {
    try {
      const value = JSON.parse(await readFile(this.recentFile, "utf8")) as unknown;
      if (!Array.isArray(value)) return [];
      const projects = value.filter(
        (item): item is RecentProject =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as RecentProject).name === "string" &&
          typeof (item as RecentProject).filePath === "string" &&
          typeof (item as RecentProject).openedAt === "string",
      );
      const available: RecentProject[] = [];
      for (const project of projects) {
        if (await exists(project.filePath)) available.push(project);
      }
      return available.slice(0, 10);
    } catch {
      return [];
    }
  }

  private async writeProject(
    directory: string,
    project: Project,
  ): Promise<SaveProjectResult> {
    await mkdir(path.join(directory, ASSETS_DIRECTORY), { recursive: true });
    const filePath = path.join(directory, PROJECT_FILENAME);
    await this.atomicWrite(
      filePath,
      JSON.stringify(createProjectFile(project), null, 2),
    );
    await this.addRecent(project.name, filePath);
    await this.clearRecovery();
    return { saved: true };
  }

  private async addRecent(name: string, filePath: string): Promise<void> {
    const previous = await this.recent();
    const next = [
      { name, filePath, openedAt: new Date().toISOString() },
      ...previous.filter((item) => item.filePath !== filePath),
    ].slice(0, 10);
    await mkdir(path.dirname(this.recentFile), { recursive: true });
    await this.atomicWrite(this.recentFile, JSON.stringify(next, null, 2));
  }

  private async copyAssets(sourceRoot: string, targetRoot: string): Promise<void> {
    const source = path.join(sourceRoot, ASSETS_DIRECTORY);
    const target = path.join(targetRoot, ASSETS_DIRECTORY);
    if (path.resolve(source) === path.resolve(target)) return;
    await mkdir(target, { recursive: true });
    if (await exists(source)) {
      await cp(source, target, { recursive: true, force: true });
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
    await rm(this.recoveryDirectory, { recursive: true, force: true });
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
