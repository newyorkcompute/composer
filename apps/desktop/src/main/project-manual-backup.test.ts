import { mkdir, readFile, symlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { createProjectFile } from "@composer/song/project-file";
import { DEMO_PROJECT } from "@composer/song";
import {
  DEFAULT_MANUAL_BACKUP_RETENTION,
  keepProjectVersion,
  listProjectManualBackups,
  manualBackupDirectory,
  pruneManualBackups,
  readProjectVersion,
} from "./project-manual-backup";
import { PROJECT_FILENAME } from "./recovery-autosave";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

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

describe("keepProjectVersion", () => {
  it("keeps nothing without a song file", async () => {
    const projectDirectory = await makeTempDir();
    await expect(keepProjectVersion(projectDirectory)).resolves.toBe(false);
    await expect(listProjectManualBackups(projectDirectory)).resolves.toEqual([]);
  });

  it("copies the song file, dated by when it was written", async () => {
    const projectDirectory = await makeTempDir();
    const songFile = path.join(projectDirectory, PROJECT_FILENAME);
    await writeProject(projectDirectory, projectDocument("Yesterday"));
    const written = new Date("2025-07-17T09:00:00.000Z");
    await utimes(songFile, written, written);

    await expect(
      keepProjectVersion(projectDirectory, { now: new Date("2025-07-18T21:30:45.123Z") }),
    ).resolves.toBe(true);

    const [version] = await listProjectManualBackups(projectDirectory);
    expect(version!.fileName).toMatch(/^project-20250718T213045123Z-[0-9a-f]{8}\.composer$/);
    expect(version!.mtimeMs).toBe(written.getTime());
    expect(await readFile(version!.filePath, "utf8")).toBe(projectDocument("Yesterday"));
  });

  it("does not keep the same song twice", async () => {
    const projectDirectory = await makeTempDir();
    await writeProject(projectDirectory, projectDocument("Same"));

    await keepProjectVersion(projectDirectory);

    await expect(keepProjectVersion(projectDirectory)).resolves.toBe(false);
    expect(await listProjectManualBackups(projectDirectory)).toHaveLength(1);
  });

  it("refuses to follow a song file that is a link", async () => {
    const projectDirectory = await makeTempDir();
    const outsideProject = path.join(await makeTempDir(), PROJECT_FILENAME);
    await writeFile(outsideProject, projectDocument("Outside"), "utf8");
    await symlink(outsideProject, path.join(projectDirectory, PROJECT_FILENAME));

    await expect(keepProjectVersion(projectDirectory)).rejects.toThrow();
    expect(await listProjectManualBackups(projectDirectory)).toEqual([]);
  });
});

describe("readProjectVersion", () => {
  it("reads only versions of the project", async () => {
    const projectDirectory = await makeTempDir();
    await writeProject(projectDirectory, projectDocument("Kept"));
    await keepProjectVersion(projectDirectory);
    const [version] = await listProjectManualBackups(projectDirectory);

    expect((await readProjectVersion(projectDirectory, version!.fileName)).name).toBe("Kept");
    await expect(
      readProjectVersion(projectDirectory, `../${PROJECT_FILENAME}`),
    ).rejects.toThrow(/no such version/i);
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
