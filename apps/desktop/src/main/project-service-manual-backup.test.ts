import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { showSaveDialog } = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog,
    showMessageBox: vi.fn(),
  },
  net: { fetch: vi.fn() },
}));

import { DEMO_PROJECT } from "@composer/song";
import { createProjectFile } from "@composer/song/project-file";
import {
  backupExistingProjectDocument,
  DEFAULT_MANUAL_BACKUP_RETENTION,
  listProjectManualBackups,
  MANUAL_BACKUP_DIRECTORY,
} from "./project-manual-backup";
import { createTestProjectService } from "../test/project-service";
import {
  ASSETS_DIRECTORY,
  PROJECT_FILENAME,
} from "./recovery-autosave";
import { audioClip, projectWithAudioClips, wavBytes } from "../test/audio-project";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

function projectDocument(name: string): string {
  return JSON.stringify(
    createProjectFile({ ...DEMO_PROJECT, name }),
    null,
    2,
  );
}

afterEach(() => {
  showSaveDialog.mockReset();
});

describe("ProjectService manual save backups", () => {
  it("creates no backup on first Save As", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const target = path.join(await makeTempDir(), `${DEMO_PROJECT.name}.composer-project`);
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await service.saveAs({} as never, DEMO_PROJECT);

    expect(await listProjectManualBackups(target)).toEqual([]);
    expect(await readFile(path.join(target, PROJECT_FILENAME), "utf8")).toBe(
      projectDocument(DEMO_PROJECT.name),
    );
  });

  it("keeps backups in the project when their folder is a link to another place", async () => {
    const outside = await makeTempDir();
    const project = await makeTempDir();
    await writeFile(path.join(project, PROJECT_FILENAME), projectDocument("Shared"));
    await symlink(outside, path.join(project, MANUAL_BACKUP_DIRECTORY));

    await backupExistingProjectDocument(project);

    expect(await readdir(outside)).toEqual([]);
    expect(await listProjectManualBackups(project)).toHaveLength(1);
  });

  it("backs up prior project content on repeated manual saves", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const target = path.join(await makeTempDir(), "Version One.composer-project");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await service.saveAs({} as never, { ...DEMO_PROJECT, name: "Version One" });
    await service.save({} as never, { ...DEMO_PROJECT, name: "Version Two" });
    await service.save({} as never, { ...DEMO_PROJECT, name: "Version Three" });

    const backups = await listProjectManualBackups(target);
    expect(backups).toHaveLength(2);
    expect(await readFile(backups[0]!.filePath, "utf8")).toBe(
      projectDocument("Version One"),
    );
    expect(await readFile(backups[1]!.filePath, "utf8")).toBe(
      projectDocument("Version Two"),
    );
    expect(await readFile(path.join(target, PROJECT_FILENAME), "utf8")).toBe(
      projectDocument("Version Three"),
    );
  });

  it("backs up an existing document when Save As overwrites a project folder", async () => {
    const userData = await makeTempDir();
    const target = path.join(await makeTempDir(), "Replacement.composer-project");
    await mkdir(path.join(target, ASSETS_DIRECTORY), { recursive: true });
    await writeFile(
      path.join(target, PROJECT_FILENAME),
      projectDocument("Existing Project"),
      "utf8",
    );

    const service = createTestProjectService(userData);
    await service.initialize();
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await service.saveAs({} as never, { ...DEMO_PROJECT, name: "Replacement" });

    const backups = await listProjectManualBackups(target);
    expect(backups).toHaveLength(1);
    expect(await readFile(backups[0]!.filePath, "utf8")).toBe(
      projectDocument("Existing Project"),
    );
    expect(await readFile(path.join(target, PROJECT_FILENAME), "utf8")).toBe(
      projectDocument("Replacement"),
    );
  });

  it("does not copy audio assets into manual backups", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(64),
      1,
    );
    const project = {
      ...projectWithAudioClips(audioClip(imported.assetPath)),
      name: "With Audio",
    };
    const target = path.join(await makeTempDir(), "audio-project");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await service.saveAs({} as never, project);
    await service.save({} as never, { ...project, name: "With Audio v2" });

    const backupRoot = path.join(target, MANUAL_BACKUP_DIRECTORY);
    const backupEntries = await readdir(backupRoot, { withFileTypes: true });
    expect(backupEntries.every((entry) => entry.isFile())).toBe(true);
    expect(backupEntries.some((entry) => entry.name.endsWith(".composer"))).toBe(
      true,
    );
    expect(
      backupEntries.some((entry) => entry.name.endsWith(".wav")),
    ).toBe(false);
    expect(await readFile(path.join(target, imported.assetPath))).toBeTruthy();
  });

  it("retains only the newest manual backups after many saves", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const target = path.join(await makeTempDir(), "Version 0.composer-project");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await service.saveAs(
      {} as never,
      { ...DEMO_PROJECT, name: "Version 0" },
    );
    for (let index = 1; index <= DEFAULT_MANUAL_BACKUP_RETENTION + 1; index += 1) {
      await service.save(
        {} as never,
        { ...DEMO_PROJECT, name: `Version ${index}` },
      );
    }

    const backups = await listProjectManualBackups(target);
    expect(backups).toHaveLength(DEFAULT_MANUAL_BACKUP_RETENTION);
    expect(await readFile(backups[0]!.filePath, "utf8")).toBe(
      projectDocument("Version 1"),
    );
    expect(await readFile(backups.at(-1)!.filePath, "utf8")).toBe(
      projectDocument(`Version ${DEFAULT_MANUAL_BACKUP_RETENTION}`),
    );
  });

  it("does not create manual backups during autosave", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(32),
      1,
    );
    const project = projectWithAudioClips(audioClip(imported.assetPath));
    const target = path.join(await makeTempDir(), "autosave-project");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await service.saveAs({} as never, project);
    const savedDocument = await readFile(
      path.join(target, PROJECT_FILENAME),
      "utf8",
    );
    await service.autosave({ ...project, name: "Autosaved Name" });
    await service.autosave({ ...project, name: "Autosaved Again" });

    expect(await listProjectManualBackups(target)).toEqual([]);
    expect(await readFile(path.join(target, PROJECT_FILENAME), "utf8")).toBe(
      savedDocument,
    );
  });
});
