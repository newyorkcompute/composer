import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { showOpenDialog, showSaveDialog } = vi.hoisted(() => ({
  showOpenDialog: vi.fn(),
  showSaveDialog: vi.fn(),
}));

vi.mock("electron", () => ({
  dialog: { showOpenDialog, showSaveDialog, showMessageBox: vi.fn() },
  net: { fetch: vi.fn() },
}));

import { DEMO_PROJECT } from "@composer/song";
import type { ProjectService } from "./project-service";
import { RecentProjects } from "./recent-projects";
import { createTestProjectService } from "../test/project-service";
import { freeProjectDirectory, ProjectsFolder } from "./projects-folder";
import { PROJECT_FILENAME } from "./recovery-autosave";

const WINDOW = {} as never;
const SONG = { ...DEMO_PROJECT, name: "My Song" };

let root: string;
let userData: string;
let defaultPath: string;
let folder: ProjectsFolder;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "composer-projects-folder-"));
  userData = path.join(root, "user-data");
  defaultPath = path.join(root, "Music", "Composer");
  folder = new ProjectsFolder(userData, defaultPath);
});

afterEach(async () => {
  vi.resetAllMocks();
  await rm(root, { recursive: true, force: true });
});

function pickFolder(directory: string): void {
  showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [directory] });
}

/** Accept whatever the save dialog suggests. */
function acceptSuggestion(): void {
  showSaveDialog.mockImplementation(async (_parent, { defaultPath: filePath }) => ({
    canceled: false,
    filePath,
  }));
}

describe("ProjectsFolder", () => {
  it("remembers the chosen folder until it is reset", async () => {
    const chosen = path.join(root, "Songs");
    expect(await folder.getStatus()).toEqual({ path: defaultPath, isDefault: true });

    pickFolder(chosen);
    expect(await folder.choose(WINDOW)).toEqual({ path: chosen, isDefault: false });
    const relaunched = new ProjectsFolder(userData, defaultPath);
    expect(await relaunched.getStatus()).toEqual({ path: chosen, isDefault: false });

    expect(await relaunched.reset()).toEqual({ path: defaultPath, isDefault: true });
    expect(await folder.getStatus()).toEqual({ path: defaultPath, isDefault: true });
  });

  it("keeps the folder when the dialog is cancelled", async () => {
    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    expect(await folder.choose(WINDOW)).toBeNull();
    expect(await folder.getStatus()).toEqual({ path: defaultPath, isDefault: true });
  });

  it("treats choosing the default folder as going back to the default", async () => {
    pickFolder(path.join(root, "Songs"));
    await folder.choose(WINDOW);
    pickFolder(defaultPath);
    expect(await folder.choose(WINDOW)).toEqual({ path: defaultPath, isDefault: true });
  });

  it.each(["not json", '{"path":"relative"}', "null"])(
    "uses the default when the saved setting is %s",
    async (contents) => {
      await mkdir(userData, { recursive: true });
      await writeFile(path.join(userData, "projects-folder.json"), contents);
      expect(await folder.getStatus()).toEqual({ path: defaultPath, isDefault: true });
    },
  );

  it("falls back to the default when the chosen folder can't be created", async () => {
    const blocker = path.join(root, "drive");
    await writeFile(blocker, "");
    pickFolder(path.join(blocker, "Songs"));
    await folder.choose(WINDOW);

    expect(await folder.prepare()).toBe(defaultPath);
    expect((await stat(defaultPath)).isDirectory()).toBe(true);
  });
});

describe("freeProjectDirectory", () => {
  it.each([
    ["My Song", "My Song"],
    ["夜の歌", "夜の歌"],
    ["AC/DC: live?", "AC-DC- live"],
    ["../..", "Untitled"],
    ["  ", "Untitled"],
    ["x".repeat(200), "x".repeat(50)],
  ])("names the folder for %j", async (name, expected) => {
    expect(await freeProjectDirectory(root, name)).toBe(
      path.join(root, `${expected}.composer-project`),
    );
  });

  it("skips names that are taken", async () => {
    await mkdir(path.join(root, "My Song.composer-project"));
    await mkdir(path.join(root, "My Song 2.composer-project"));
    expect(await freeProjectDirectory(root, "My Song")).toBe(
      path.join(root, "My Song 3.composer-project"),
    );
    expect(await freeProjectDirectory(root, "My Song 2")).toBe(
      path.join(root, "My Song 3.composer-project"),
    );
  });
});

describe("saving into the projects folder", () => {
  let service: ProjectService;

  beforeEach(async () => {
    service = createTestProjectService(userData, { projectsFolder: folder });
    await service.initialize();
    acceptSuggestion();
  });

  it("saves new projects there, each with its audio, without reusing a folder", async () => {
    const audio = new Uint8Array(12);
    audio.set(Buffer.from("RIFF"), 0);
    audio.set(Buffer.from("WAVE"), 8);
    const imported = await service.importAudioFromBytes("take.wav", audio, 1);
    await service.save(WINDOW, SONG);
    const first = path.join(defaultPath, "My Song.composer-project");
    expect(service.getCurrentProjectDirectory()).toBe(first);
    expect(new Uint8Array(await readFile(path.join(first, imported.assetPath)))).toEqual(audio);

    await service.startNew();
    await service.save(WINDOW, SONG);
    expect(service.getCurrentProjectDirectory()).toBe(
      path.join(defaultPath, "My Song 2.composer-project"),
    );
  });

  it("keeps an existing project where it is, and suggests Save As beside it", async () => {
    const elsewhere = path.join(root, "Desktop", "old-song.composer-project");
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: elsewhere });
    await service.save(WINDOW, SONG);
    await service.startNew();

    await service.openPath(path.join(elsewhere, PROJECT_FILENAME));
    showSaveDialog.mockClear();
    await service.save(WINDOW, SONG);
    expect(showSaveDialog).not.toHaveBeenCalled();
    expect(service.getCurrentProjectDirectory()).toBe(elsewhere);

    await service.saveAs(WINDOW, SONG);
    expect(service.getCurrentProjectDirectory()).toBe(
      path.join(root, "Desktop", "My Song.composer-project"),
    );
  });

  it("names the project after the folder it is saved as", async () => {
    const target = path.join(defaultPath, "夜の歌.composer-project");
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: target });
    expect(await service.save(WINDOW, SONG)).toEqual({ saved: true, name: "夜の歌" });
    expect((await new RecentProjects(userData).list())[0]?.name).toBe("夜の歌");
    expect((await service.openPath(path.join(target, PROJECT_FILENAME)))?.project.name).toBe(
      "夜の歌",
    );
  });

  it("starts Open there only once the folder exists", async () => {
    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    await service.open(WINDOW);
    expect(showOpenDialog.mock.lastCall?.[1]).not.toHaveProperty("defaultPath");

    await folder.prepare();
    await service.open(WINDOW);
    expect(showOpenDialog.mock.lastCall?.[1]).toHaveProperty("defaultPath", defaultPath);
  });

  it("uses the projects folder when the open project's folder is gone", async () => {
    const drive = path.join(root, "drive");
    showSaveDialog.mockResolvedValueOnce({
      canceled: false,
      filePath: path.join(drive, "song.composer-project"),
    });
    await service.save(WINDOW, SONG);
    await rm(drive, { recursive: true });

    showSaveDialog.mockResolvedValueOnce({ canceled: true });
    await service.saveAs(WINDOW, SONG);
    expect(showSaveDialog.mock.lastCall?.[1]).toHaveProperty(
      "defaultPath",
      path.join(defaultPath, "My Song.composer-project"),
    );
  });
});
