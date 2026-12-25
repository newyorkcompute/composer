import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { dialog, type BrowserWindow } from "electron";

import type { ProjectsFolderStatus } from "../shared/projects-folder";
import { pathExists } from "./path-exists";

const PROJECT_EXTENSION = ".composer-project";
const MAX_NAME_CHARACTERS = 50;

/** The folder new projects are saved in, which the user can change. */
export class ProjectsFolder {
  private readonly settingFile: string;

  constructor(
    userDataDirectory: string,
    private readonly defaultPath: string,
  ) {
    this.settingFile = path.join(userDataDirectory, "projects-folder.json");
  }

  async getStatus(): Promise<ProjectsFolderStatus> {
    const chosen = await this.readChosenPath();
    return { path: chosen ?? this.defaultPath, isDefault: chosen === null };
  }

  /** Where projects may be: the chosen folder, and the default that `prepare` falls back to. */
  async locations(): Promise<string[]> {
    const { path: current } = await this.getStatus();
    return [...new Set([current, this.defaultPath])];
  }

  /** Null if the user cancels. Existing projects are not moved. */
  async choose(parent: BrowserWindow): Promise<ProjectsFolderStatus | null> {
    const { path: current } = await this.getStatus();
    const result = await dialog.showOpenDialog(parent, {
      title: "Choose projects folder",
      message: "Choose where Composer saves new projects.",
      buttonLabel: "Choose",
      defaultPath: current,
      properties: ["openDirectory", "createDirectory"],
    });
    const chosen = result.filePaths[0];
    if (result.canceled || !chosen) return null;
    if (path.resolve(chosen) === path.resolve(this.defaultPath)) return this.reset();

    await mkdir(path.dirname(this.settingFile), { recursive: true });
    await writeFile(this.settingFile, JSON.stringify({ version: 1, path: chosen }), "utf8");
    return this.getStatus();
  }

  async reset(): Promise<ProjectsFolderStatus> {
    await rm(this.settingFile, { force: true });
    return this.getStatus();
  }

  /**
   * Creates the folder if needed. Falls back to the default when the chosen one
   * can't be created, for example because its drive is disconnected.
   */
  async prepare(): Promise<string> {
    const { path: folder } = await this.getStatus();
    try {
      await mkdir(folder, { recursive: true });
      return folder;
    } catch {
      await mkdir(this.defaultPath, { recursive: true }).catch(console.error);
      return this.defaultPath;
    }
  }

  private async readChosenPath(): Promise<string | null> {
    try {
      const { path: chosen } = JSON.parse(
        await readFile(this.settingFile, "utf8"),
      ) as { path?: unknown };
      return typeof chosen === "string" && path.isAbsolute(chosen) ? chosen : null;
    } catch {
      return null;
    }
  }
}

function projectFolderName(projectName: string): string {
  const safe = projectName
    .normalize("NFC")
    .replace(/[\p{Cc}/\\:*?"<>|]+/gu, "-")
    .replace(/^[\s.-]+/, "");
  const short = Array.from(safe).slice(0, MAX_NAME_CHARACTERS).join("");
  return short.replace(/[\s.-]+$/, "") || "Untitled";
}

/** A folder for the project that isn't taken yet, so saving can't land in another project. */
export async function freeProjectDirectory(
  parentDirectory: string,
  projectName: string,
): Promise<string> {
  const name = projectFolderName(projectName);
  const [, base = name, number = "1"] = /^(.+) (\d{1,4})$/.exec(name) ?? [];
  let candidate = path.join(parentDirectory, `${name}${PROJECT_EXTENSION}`);
  for (let next = Number(number) + 1; await pathExists(candidate); next += 1) {
    candidate = path.join(parentDirectory, `${base} ${next}${PROJECT_EXTENSION}`);
  }
  return candidate;
}

/** The name the user typed in the save dialog. */
export function projectNameFromDirectory(directory: string): string {
  return path.basename(directory, PROJECT_EXTENSION).trim();
}
