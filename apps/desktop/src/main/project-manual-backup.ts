import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";

import { PROJECT_FILENAME } from "./recovery-autosave";

/** Hidden directory inside each project that stores manual-save document backups. */
export const MANUAL_BACKUP_DIRECTORY = ".composer-backups";

/**
 * Default number of prior `project.composer` versions to retain after each
 * successful manual save that overwrites an existing project document.
 */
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
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  const hours = String(now.getUTCHours()).padStart(2, "0");
  const minutes = String(now.getUTCMinutes()).padStart(2, "0");
  const seconds = String(now.getUTCSeconds()).padStart(2, "0");
  const millis = String(now.getUTCMilliseconds()).padStart(3, "0");
  return `project-${year}${month}${day}T${hours}${minutes}${seconds}${millis}Z-${randomUUID().slice(0, 8)}.composer`;
}

function isManualBackupFilename(filename: string): boolean {
  return BACKUP_FILENAME_PATTERN.test(filename);
}

async function atomicWriteProjectDocument(
  projectPath: string,
  contents: string,
): Promise<void> {
  const temporaryPath = `${projectPath}.tmp-${randomUUID()}`;
  let temporaryHandle: FileHandle | null = null;
  let temporaryCreated = false;
  try {
    temporaryHandle = await open(
      temporaryPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    temporaryCreated = true;
    await temporaryHandle.writeFile(contents, "utf8");
    await temporaryHandle.close();
    temporaryHandle = null;
    await rename(temporaryPath, projectPath);
    temporaryCreated = false;
  } finally {
    await temporaryHandle?.close().catch(() => undefined);
    if (temporaryCreated) {
      await rm(temporaryPath, { force: true }).catch(() => undefined);
    }
  }
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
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
  if (!(await exists(backupRoot))) return [];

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
 * Copies the current `project.composer` into the project's manual backup
 * directory. Returns `null` when no existing project document is present.
 */
export async function backupExistingProjectDocument(
  projectDirectory: string,
  options: { now?: Date } = {},
): Promise<string | null> {
  const projectPath = path.join(projectDirectory, PROJECT_FILENAME);
  if (!(await exists(projectPath))) return null;

  const backupRoot = manualBackupDirectory(projectDirectory);
  await mkdir(backupRoot, { recursive: true });

  const backupPath = path.join(
    backupRoot,
    createManualBackupFilename(options.now),
  );
  await atomicCopyRegularFile(projectPath, backupPath);
  return backupPath;
}

/**
 * Removes the oldest manual backups once a new save has succeeded, keeping at
 * most `retention` files.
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

export type ManualSaveBackupHooks = {
  backupExistingProjectDocument?: typeof backupExistingProjectDocument;
  pruneManualBackups?: typeof pruneManualBackups;
  writeProjectDocument?: (projectPath: string, contents: string) => Promise<void>;
};

/**
 * Manual-save path: optionally back up the existing project document, write the
 * new document atomically, then prune old backups only after the write succeeds.
 */
export async function runManualSaveWithBackup(
  projectDirectory: string,
  projectContents: string,
  hooks: ManualSaveBackupHooks = {},
): Promise<{
  createdBackupPath: string | null;
  pruneError?: unknown;
}> {
  const backupExisting =
    hooks.backupExistingProjectDocument ?? backupExistingProjectDocument;
  const pruneBackups = hooks.pruneManualBackups ?? pruneManualBackups;
  const writeProjectDocument =
    hooks.writeProjectDocument ?? atomicWriteProjectDocument;

  const projectPath = path.join(projectDirectory, PROJECT_FILENAME);
  const createdBackupPath = await backupExisting(projectDirectory);

  try {
    await writeProjectDocument(projectPath, projectContents);
  } catch (error) {
    if (createdBackupPath) {
      await rm(createdBackupPath, { force: true }).catch(() => undefined);
    }
    throw error;
  }

  let pruneError: unknown;
  if (createdBackupPath) {
    try {
      await pruneBackups(projectDirectory);
    } catch (error) {
      pruneError = error;
    }
  }

  return pruneError === undefined
    ? { createdBackupPath }
    : { createdBackupPath, pruneError };
}
