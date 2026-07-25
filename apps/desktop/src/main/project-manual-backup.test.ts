import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createProjectFile } from "../shared/project-file";
import { DEMO_PROJECT } from "../renderer/lib/project";
import {
  backupExistingProjectDocument,
  createManualBackupFilename,
  DEFAULT_MANUAL_BACKUP_RETENTION,
  listProjectManualBackups,
  manualBackupDirectory,
  pruneManualBackups,
  runManualSaveWithBackup,
} from "./project-manual-backup";
import { PROJECT_FILENAME } from "./recovery-autosave";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-manual-backup-"));
  tempDirs.push(directory);
  return directory;
}

function projectDocument(name: string): string {
  return JSON.stringify(
    createProjectFile({ ...DEMO_PROJECT, name }),
    null,
    2,
  );
}

async function writeProject(
  projectDirectory: string,
  contents: string,
): Promise<void> {
  await writeFile(path.join(projectDirectory, PROJECT_FILENAME), contents, "utf8");
}

async function seedBackup(
  projectDirectory: string,
  fileName: string,
  contents: string,
): Promise<void> {
  const backupRoot = manualBackupDirectory(projectDirectory);
  await mkdir(backupRoot, { recursive: true });
  await writeFile(path.join(backupRoot, fileName), contents, "utf8");
}

async function seedOrderedBackup(
  projectDirectory: string,
  index: number,
  contents: string,
): Promise<string> {
  const fileName = `project-20250718T${String(index).padStart(9, "0")}Z-${String(index).padStart(8, "0")}.composer`;
  await seedBackup(projectDirectory, fileName, contents);
  return fileName;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("createManualBackupFilename", () => {
  it("uses a collision-resistant UTC timestamp and suffix", () => {
    const fileName = createManualBackupFilename(
      new Date("2025-07-18T21:30:45.123Z"),
    );
    expect(fileName).toMatch(
      /^project-20250718T213045123Z-[0-9a-f]{8}\.composer$/,
    );
  });
});

describe("backupExistingProjectDocument", () => {
  it("returns null when no project document exists", async () => {
    const projectDirectory = await makeTempDir();
    await expect(
      backupExistingProjectDocument(projectDirectory),
    ).resolves.toBeNull();
    await expect(
      listProjectManualBackups(projectDirectory),
    ).resolves.toEqual([]);
  });

  it("copies the existing project document into the backup directory", async () => {
    const projectDirectory = await makeTempDir();
    const original = projectDocument("Before Save");
    await writeProject(projectDirectory, original);

    const backupPath = await backupExistingProjectDocument(projectDirectory, {
      now: new Date("2025-07-18T21:30:45.123Z"),
    });

    expect(backupPath).toMatch(
      new RegExp(
        `^${manualBackupDirectory(projectDirectory).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/project-20250718T213045123Z-[0-9a-f]{8}\\.composer$`,
      ),
    );
    expect(await readFile(backupPath!, "utf8")).toBe(original);
    expect(await readFile(path.join(projectDirectory, PROJECT_FILENAME), "utf8")).toBe(
      original,
    );
  });

  it("refuses to back up a symlinked project document", async () => {
    const projectDirectory = await makeTempDir();
    const outsideDirectory = await makeTempDir();
    const outsideProject = path.join(outsideDirectory, PROJECT_FILENAME);
    await writeFile(outsideProject, projectDocument("Outside"), "utf8");
    await symlink(
      outsideProject,
      path.join(projectDirectory, PROJECT_FILENAME),
    );

    await expect(
      backupExistingProjectDocument(projectDirectory),
    ).rejects.toThrow();
    expect(await listProjectManualBackups(projectDirectory)).toEqual([]);
  });
});

describe("listProjectManualBackups", () => {
  it("lists backups oldest-first and ignores unknown files", async () => {
    const projectDirectory = await makeTempDir();
    await seedBackup(
      projectDirectory,
      "project-20250718T100000000Z-aaaaaaaa.composer",
      projectDocument("First"),
    );
    await seedBackup(
      projectDirectory,
      "project-20250718T110000000Z-bbbbbbbb.composer",
      projectDocument("Second"),
    );
    await seedBackup(projectDirectory, "notes.txt", "ignore me");

    const backups = await listProjectManualBackups(projectDirectory);
    expect(backups.map((entry) => entry.fileName)).toEqual([
      "project-20250718T100000000Z-aaaaaaaa.composer",
      "project-20250718T110000000Z-bbbbbbbb.composer",
    ]);
  });

  it("ignores symlinks with backup-shaped filenames", async () => {
    const projectDirectory = await makeTempDir();
    const outsideDirectory = await makeTempDir();
    const outsideProject = path.join(outsideDirectory, "outside.composer");
    await writeFile(outsideProject, projectDocument("Outside"), "utf8");
    const backupRoot = manualBackupDirectory(projectDirectory);
    await mkdir(backupRoot, { recursive: true });
    await symlink(
      outsideProject,
      path.join(
        backupRoot,
        "project-20250718T120000000Z-cccccccc.composer",
      ),
    );

    expect(await listProjectManualBackups(projectDirectory)).toEqual([]);
  });
});

describe("pruneManualBackups", () => {
  it("removes only the oldest backups beyond the retention limit", async () => {
    const projectDirectory = await makeTempDir();
    const names: string[] = [];
    for (let index = 0; index < 12; index += 1) {
      names.push(
        await seedOrderedBackup(
          projectDirectory,
          index,
          projectDocument(`Version ${index}`),
        ),
      );
    }

    await pruneManualBackups(projectDirectory, DEFAULT_MANUAL_BACKUP_RETENTION);

    const remaining = await listProjectManualBackups(projectDirectory);
    expect(remaining).toHaveLength(DEFAULT_MANUAL_BACKUP_RETENTION);
    expect(remaining.map((entry) => entry.fileName)).toEqual(
      names.slice(-DEFAULT_MANUAL_BACKUP_RETENTION),
    );
    expect(
      await readFile(remaining[0]!.filePath, "utf8"),
    ).toContain(`Version ${12 - DEFAULT_MANUAL_BACKUP_RETENTION}`);
  });

  it("requires retention to be a non-negative integer", async () => {
    const projectDirectory = await makeTempDir();
    await expect(pruneManualBackups(projectDirectory, 1.5)).rejects.toThrow(
      /non-negative integer/i,
    );
    await expect(pruneManualBackups(projectDirectory, -1)).rejects.toThrow(
      /non-negative integer/i,
    );
  });
});

describe("runManualSaveWithBackup", () => {
  it("creates no backup on first save", async () => {
    const projectDirectory = await makeTempDir();
    const next = projectDocument("First Save");

    await runManualSaveWithBackup(projectDirectory, next);

    expect(await listProjectManualBackups(projectDirectory)).toEqual([]);
    expect(await readFile(path.join(projectDirectory, PROJECT_FILENAME), "utf8")).toBe(
      next,
    );
  });

  it("preserves prior project content in backups on repeated saves", async () => {
    const projectDirectory = await makeTempDir();
    const first = projectDocument("Version One");
    const second = projectDocument("Version Two");
    const third = projectDocument("Version Three");

    await runManualSaveWithBackup(projectDirectory, first);
    // Backup filenames include UTC milliseconds; space saves so ordering is
    // stable when sorting by name (UUID tie-break is not chronological).
    await new Promise((resolve) => setTimeout(resolve, 5));
    await runManualSaveWithBackup(projectDirectory, second);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await runManualSaveWithBackup(projectDirectory, third);

    const backups = await listProjectManualBackups(projectDirectory);
    expect(backups).toHaveLength(2);
    expect(await readFile(backups[0]!.filePath, "utf8")).toBe(first);
    expect(await readFile(backups[1]!.filePath, "utf8")).toBe(second);
    expect(await readFile(path.join(projectDirectory, PROJECT_FILENAME), "utf8")).toBe(
      third,
    );
  });

  it("prunes oldest backups only after the new save succeeds", async () => {
    const projectDirectory = await makeTempDir();
    const names: string[] = [];
    for (let index = 0; index < DEFAULT_MANUAL_BACKUP_RETENTION; index += 1) {
      names.push(
        await seedOrderedBackup(
          projectDirectory,
          index,
          projectDocument(`Seeded ${index}`),
        ),
      );
    }
    await writeProject(projectDirectory, projectDocument("Current"));

    const prune = vi.fn(async () => {
      await pruneManualBackups(projectDirectory, DEFAULT_MANUAL_BACKUP_RETENTION);
    });
    const writeProjectDocument = vi.fn(async (projectPath, contents) => {
      await writeFile(projectPath, contents, "utf8");
    });

    await runManualSaveWithBackup(projectDirectory, projectDocument("Next"), {
      pruneManualBackups: prune,
      writeProjectDocument,
    });

    expect(writeProjectDocument).toHaveBeenCalledOnce();
    expect(prune).toHaveBeenCalledOnce();
    const remaining = await listProjectManualBackups(projectDirectory);
    expect(remaining).toHaveLength(DEFAULT_MANUAL_BACKUP_RETENTION);
    expect(remaining.slice(0, -1).map((entry) => entry.fileName)).toEqual(
      names.slice(1),
    );
    expect(remaining.at(-1)!.fileName).toMatch(
      /^project-\d{8}T\d{9}Z-[0-9a-f]{8}\.composer$/,
    );
  });

  it("does not prune backups when the new save fails", async () => {
    const projectDirectory = await makeTempDir();
    for (let index = 0; index < DEFAULT_MANUAL_BACKUP_RETENTION; index += 1) {
      await seedOrderedBackup(
        projectDirectory,
        index,
        projectDocument(`Seeded ${index}`),
      );
    }
    const current = projectDocument("Current");
    await writeProject(projectDirectory, current);

    const prune = vi.fn(async () => undefined);
    await expect(
      runManualSaveWithBackup(projectDirectory, projectDocument("Broken"), {
        pruneManualBackups: prune,
        writeProjectDocument: async () => {
          throw new Error("disk full");
        },
      }),
    ).rejects.toThrow(/disk full/i);

    expect(prune).not.toHaveBeenCalled();
    expect(await listProjectManualBackups(projectDirectory)).toHaveLength(
      DEFAULT_MANUAL_BACKUP_RETENTION,
    );
    expect(await readFile(path.join(projectDirectory, PROJECT_FILENAME), "utf8")).toBe(
      current,
    );
  });

  it("removes a just-created backup when the new save fails", async () => {
    const projectDirectory = await makeTempDir();
    await writeProject(projectDirectory, projectDocument("Current"));

    await expect(
      runManualSaveWithBackup(projectDirectory, projectDocument("Broken"), {
        writeProjectDocument: async () => {
          throw new Error("write failed");
        },
      }),
    ).rejects.toThrow(/write failed/i);

    expect(await listProjectManualBackups(projectDirectory)).toEqual([]);
    expect(await readFile(path.join(projectDirectory, PROJECT_FILENAME), "utf8")).toBe(
      projectDocument("Current"),
    );
  });

  it("cleans up the temporary project file when atomic rename fails", async () => {
    const projectDirectory = await makeTempDir();
    await mkdir(path.join(projectDirectory, PROJECT_FILENAME));

    await expect(
      runManualSaveWithBackup(projectDirectory, projectDocument("Next"), {
        backupExistingProjectDocument: async () => null,
      }),
    ).rejects.toThrow();

    expect(
      (await readdir(projectDirectory)).filter((fileName) =>
        fileName.startsWith(`${PROJECT_FILENAME}.tmp-`),
      ),
    ).toEqual([]);
  });

  it("reports pruning failure diagnostically after a successful save and retries later", async () => {
    const projectDirectory = await makeTempDir();
    for (let index = 0; index < DEFAULT_MANUAL_BACKUP_RETENTION; index += 1) {
      await seedOrderedBackup(
        projectDirectory,
        index,
        projectDocument(`Seeded ${index}`),
      );
    }
    await writeProject(projectDirectory, projectDocument("Current"));
    const pruneFailure = new Error("backup directory temporarily locked");

    const firstResult = await runManualSaveWithBackup(
      projectDirectory,
      projectDocument("Saved Despite Prune Failure"),
      {
        pruneManualBackups: async () => {
          throw pruneFailure;
        },
      },
    );

    expect(firstResult.pruneError).toBe(pruneFailure);
    expect(
      await readFile(path.join(projectDirectory, PROJECT_FILENAME), "utf8"),
    ).toBe(projectDocument("Saved Despite Prune Failure"));
    expect(await listProjectManualBackups(projectDirectory)).toHaveLength(
      DEFAULT_MANUAL_BACKUP_RETENTION + 1,
    );

    const secondResult = await runManualSaveWithBackup(
      projectDirectory,
      projectDocument("Next Save"),
    );

    expect(secondResult.pruneError).toBeUndefined();
    expect(await listProjectManualBackups(projectDirectory)).toHaveLength(
      DEFAULT_MANUAL_BACKUP_RETENTION,
    );
    expect(
      await readFile(path.join(projectDirectory, PROJECT_FILENAME), "utf8"),
    ).toBe(projectDocument("Next Save"));
  });
});
