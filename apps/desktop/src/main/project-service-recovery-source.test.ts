import { mkdir, readFile, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { showMessageBox, showSaveDialog } = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  showSaveDialog: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: { showOpenDialog: vi.fn(), showSaveDialog, showMessageBox },
  net: { fetch: vi.fn() },
}));

import type { Project } from "@composer/song";
import { audioClip, projectWithAudioClips, wavBytes } from "../test/audio-project";
import { createTestProjectService } from "../test/project-service";
import { OWN_CHATS } from "../test/chat-seal";
import { tempDirMaker } from "../test/temp-dirs";
import { ChatStore } from "./chat-store";
import type { ProjectService } from "./project-service";
import { PROJECT_FILENAME } from "./recovery-autosave";

const WINDOW = {} as never;
const RESTORE = { response: 0 };
const DISCARD = { response: 1 };
const makeTempDir = tempDirMaker();

let userData: string;

/** A new service on the same files, as after the app crashed and was started again. */
async function launch(): Promise<ProjectService> {
  const service = createTestProjectService(userData);
  await service.initialize();
  return service;
}

const chatOf = (service: ProjectService) =>
  new ChatStore((task) => service.withProjectFolder(task), OWN_CHATS);

const CHAT = {
  version: 1 as const,
  chatId: "chat-1",
  updatedAt: "2026-12-27T20:00:00.000Z",
  messages: [{ id: "m1", role: "user" as const, parts: [{ type: "text" as const, text: "Hi" }] }],
};

async function importSong(service: ProjectService): Promise<Project> {
  const { assetPath } = await service.importAudioFromBytes("take.wav", wavBytes(48), 1);
  return projectWithAudioClips(audioClip(assetPath));
}

/** Changes that can't get into the project, as when its folder can't be written to. */
async function autosaveOutsideProject(service: ProjectService, song: Project): Promise<void> {
  const file = path.join(service.getCurrentProjectDirectory()!, PROJECT_FILENAME);
  await rename(file, `${file}.away`);
  await expect(
    service.autosave(song, service.getGeneration().projectGeneration),
  ).rejects.toThrow();
  await rename(`${file}.away`, file);
}

const readTempo = async (directory: string): Promise<number> =>
  JSON.parse(await readFile(path.join(directory, PROJECT_FILENAME), "utf8")).project.tempo;

beforeEach(async () => {
  userData = await makeTempDir();
});

afterEach(() => {
  vi.resetAllMocks();
});

describe("a song recovered after a crash", () => {
  it("is saved back to its own project, and keeps its chat", async () => {
    const directory = path.join(await makeTempDir(), "song");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
    const before = await launch();
    const song = await importSong(before);
    await before.saveAs(WINDOW, song);
    await chatOf(before).save(CHAT, 1);
    await autosaveOutsideProject(before, { ...song, tempo: 97 });

    const after = await launch();
    showMessageBox.mockResolvedValue(RESTORE);
    const recovered = await after.loadRecovery(WINDOW);

    expect(recovered).toMatchObject({ isUnsaved: true, project: { tempo: 97 } });
    expect((await chatOf(after).load())?.messages).toHaveLength(1);
    showSaveDialog.mockClear();
    await after.save(WINDOW, recovered!.project);
    expect(showSaveDialog).not.toHaveBeenCalled();
    expect(await readTempo(directory)).toBe(97);
    expect(await (await launch()).loadRecovery(WINDOW)).toBeNull();
  });

  it("keeps the chat and audio of a song that was never saved", async () => {
    const before = await launch();
    const song = await importSong(before);
    await chatOf(before).save(CHAT, 1);
    await before.autosave(song, before.getGeneration().projectGeneration);

    const after = await launch();
    showMessageBox.mockResolvedValue(RESTORE);
    const recovered = await after.loadRecovery(WINDOW);
    expect((await chatOf(after).load())?.messages).toHaveLength(1);

    const directory = path.join(await makeTempDir(), "song");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
    await after.save(WINDOW, recovered!.project);
    expect(await readdir(path.join(directory, "assets"))).toHaveLength(1);
    expect(await readdir(directory)).toContain("chat.json");
  });

  it("puts back audio that its project has lost", async () => {
    const directory = path.join(await makeTempDir(), "song");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
    const before = await launch();
    const song = await importSong(before);
    await before.saveAs(WINDOW, song);
    await autosaveOutsideProject(before, { ...song, tempo: 97 });
    await rm(path.join(directory, "assets"), { recursive: true });
    await mkdir(path.join(directory, "assets"));

    showMessageBox.mockResolvedValue(RESTORE);
    await (await launch()).loadRecovery(WINDOW);

    expect(await readdir(path.join(directory, "assets"))).toHaveLength(1);
  });

  it("opens as a new song while its project is out of reach", async () => {
    const directory = path.join(await makeTempDir(), "song");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
    const before = await launch();
    const song = await importSong(before);
    await before.saveAs(WINDOW, song);
    await autosaveOutsideProject(before, { ...song, tempo: 97 });
    await rename(directory, `${directory}-unplugged`);

    const after = await launch();
    showMessageBox.mockResolvedValue(RESTORE);
    const recovered = await after.loadRecovery(WINDOW);

    expect(recovered?.project.tempo).toBe(97);
    expect(after.getCurrentProjectDirectory()).toBeNull();
    await expect(readdir(directory)).rejects.toThrow();
  });
});

describe("discarded changes", () => {
  it("are not offered again after closing without saving", async () => {
    const service = await launch();
    const song = await importSong(service);
    await service.autosave(song, service.getGeneration().projectGeneration);

    await service.discardChanges();
    // One that was still waiting when the person chose.
    await service.autosave(song, service.getGeneration().projectGeneration);

    expect(await (await launch()).loadRecovery(WINDOW)).toBeNull();
    expect(showMessageBox).not.toHaveBeenCalled();
    expect(await readdir(path.join(userData, "working-projects"))).toHaveLength(1);
  });

  it("are not offered again once undone", async () => {
    const service = await launch();
    await service.autosave(await importSong(service), service.getGeneration().projectGeneration);

    await service.dropRecovery();

    expect(await (await launch()).loadRecovery(WINDOW)).toBeNull();
  });

  it("take the working folder of a new song with them when the recovery is refused", async () => {
    const before = await launch();
    await before.autosave(await importSong(before), before.getGeneration().projectGeneration);

    showMessageBox.mockResolvedValue(DISCARD);
    await (await launch()).loadRecovery(WINDOW);

    expect(await readdir(path.join(userData, "working-projects"))).toHaveLength(1);
  });
});
