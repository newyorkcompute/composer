import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  lstat,
  open,
  readdir,
  readFile,
  rename,
  rm,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";

import { parseProjectFile } from "@composer/song/project-file";
import type { Project } from "@composer/song";
import { isOwnDirectory, makeOwnDirectory, readOwnFile } from "./own-files";
import { pathExists } from "./path-exists";
import { PROJECT_FILENAME } from "./recovery-autosave";

/** Hidden directory inside each project with older versions of its song file. */
export const MANUAL_BACKUP_DIRECTORY = ".composer-backups";

/** How many older versions a project keeps. */
export const DEFAULT_MANUAL_BACKUP_RETENTION = 10;

const BACKUP_FILENAME_PATTERN =
  /^project-\d{8}T\d{6}\d{3}Z-[0-9a-f]{8}\.composer$/;

export class ManualBackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManualBackupError";
  }
}

export function manualBackupDirectory(projectDirectory: string): string {
  return path.join(projectDirectory, MANUAL_BACKUP_DIRECTORY);
}

export function createManualBackupFilename(now = new Date()): string {
  const timestamp = now.toISOString().replace(/[-:.]/g, "");
  return `project-${timestamp}-${randomUUID().slice(0, 8)}.composer`;
}

function isManualBackupFilename(filename: string): boolean {
  return BACKUP_FILENAME_PATTERN.test(filename);
}

async function atomicCopyRegularFile(
  sourcePath: string,
  targetPath: string,
): Promise<void> {
  const temporaryPath = `${targetPath}.tmp-${randomUUID()}`;
  let sourceHandle: FileHandle | null = null;
  let targetHandle: FileHandle | null = null;
  let temporaryCreated = false;

  try {
    sourceHandle = await open(
      sourcePath,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    const sourceStat = await sourceHandle.stat();
    if (!sourceStat.isFile()) {
      throw new ManualBackupError(
        "Manual backup source is not a regular project document.",
      );
    }

    targetHandle = await open(
      temporaryPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    temporaryCreated = true;

    const buffer = Buffer.allocUnsafe(64 * 1024);
    while (true) {
      const { bytesRead } = await sourceHandle.read(
        buffer,
        0,
        buffer.byteLength,
        null,
      );
      if (bytesRead === 0) break;

      let written = 0;
      while (written < bytesRead) {
        const result = await targetHandle.write(
          buffer,
          written,
          bytesRead - written,
          null,
        );
        written += result.bytesWritten;
      }
    }

    // Dated by when that version of the song was written, not by when it was copied.
    await targetHandle.utimes(sourceStat.atime, sourceStat.mtime);
    await targetHandle.close();
    targetHandle = null;
    await sourceHandle.close();
    sourceHandle = null;
    await rename(temporaryPath, targetPath);
    temporaryCreated = false;
  } finally {
    await targetHandle?.close().catch(() => undefined);
    await sourceHandle?.close().catch(() => undefined);
    if (temporaryCreated) {
      await rm(temporaryPath, { force: true }).catch(() => undefined);
    }
  }
}

export type ManualBackupEntry = {
  fileName: string;
  filePath: string;
  mtimeMs: number;
  size: number;
};

async function readBackupEntry(
  backupRoot: string,
  fileName: string,
): Promise<ManualBackupEntry | null> {
  if (!isManualBackupFilename(fileName)) return null;
  const filePath = path.join(backupRoot, fileName);
  let fileStat: Stats;
  try {
    fileStat = await lstat(filePath);
  } catch {
    return null;
  }
  if (!fileStat.isFile()) return null;
  return {
    fileName,
    filePath,
    mtimeMs: fileStat.mtimeMs,
    size: fileStat.size,
  };
}

/**
 * Lists manual-save backups for a project, oldest first. Unknown files in the
 * backup directory are ignored so future formats stay discoverable.
 */
export async function listProjectManualBackups(
  projectDirectory: string,
): Promise<ManualBackupEntry[]> {
  const backupRoot = manualBackupDirectory(projectDirectory);
  if (!(await isOwnDirectory(backupRoot))) return [];

  const entries = await Promise.all(
    (await readdir(backupRoot)).map((fileName) =>
      readBackupEntry(backupRoot, fileName),
    ),
  );

  return entries
    .filter((entry): entry is ManualBackupEntry => entry !== null)
    .sort((left, right) => {
      const byMtime = left.mtimeMs - right.mtimeMs;
      if (byMtime !== 0) return byMtime;
      return left.fileName.localeCompare(right.fileName);
    });
}

/**
 * Keeps the song file as it is on disk now, so the person can go back to it. The oldest
 * version beyond the limit is deleted. Returns false if there is no song file, or if the
 * newest version is the same.
 */
export async function keepProjectVersion(
  projectDirectory: string,
  options: { now?: Date } = {},
): Promise<boolean> {
  const projectPath = path.join(projectDirectory, PROJECT_FILENAME);
  if (!(await pathExists(projectPath))) return false;

  const newest = (await listProjectManualBackups(projectDirectory)).at(-1);
  if (newest && (await haveSameContents(newest.filePath, projectPath))) return false;

  const backupRoot = manualBackupDirectory(projectDirectory);
  await makeOwnDirectory(backupRoot);
  await atomicCopyRegularFile(
    projectPath,
    path.join(backupRoot, createManualBackupFilename(options.now)),
  );
  // Too many versions are no reason to fail. The next one tries again.
  await pruneManualBackups(projectDirectory).catch(console.error);
  return true;
}

async function haveSameContents(first: string, second: string): Promise<boolean> {
  const [a, b] = await Promise.all([readFile(first), readFile(second)]);
  return a.equals(b);
}

/** Throws if the version is gone or damaged, or `fileName` is not one. */
export async function readProjectVersion(
  projectDirectory: string,
  fileName: string,
): Promise<Project> {
  const backupRoot = manualBackupDirectory(projectDirectory);
  if (!isManualBackupFilename(fileName) || !(await isOwnDirectory(backupRoot))) {
    throw new ManualBackupError("There is no such version of the project.");
  }
  const contents = await readOwnFile(path.join(backupRoot, fileName));
  return parseProjectFile(JSON.parse(contents) as unknown).project;
}

/**
 * Removes the oldest versions, keeping at most `retention` of them.
 */
export async function pruneManualBackups(
  projectDirectory: string,
  retention = DEFAULT_MANUAL_BACKUP_RETENTION,
): Promise<void> {
  if (!Number.isInteger(retention) || retention < 0) {
    throw new ManualBackupError(
      "Manual backup retention must be a non-negative integer.",
    );
  }

  const backups = await listProjectManualBackups(projectDirectory);
  const excess = backups.length - retention;
  if (excess <= 0) return;

  for (const backup of backups.slice(0, excess)) {
    await rm(backup.filePath, { force: true });
  }
}
