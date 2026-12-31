import {
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  truncate,
  writeFile
} from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { showSaveDialog, showOpenDialog, showItemInFolder } = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
  showOpenDialog: vi.fn(),
  showItemInFolder: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: {
    showOpenDialog,
    showSaveDialog,
    showMessageBox: vi.fn(),
  },
  net: { fetch: vi.fn() },
  shell: { showItemInFolder },
}));

import { DEMO_PROJECT } from "@composer/song";
import { MAX_IMPORT_FILE_BYTES } from "../shared/import-limits";
import { ChatStore } from "./chat-store";
import { RecentProjects } from "./recent-projects";
import { createTestProjectService } from "../test/project-service";
import { wavBytes } from "../test/audio-project";
import { OWN_CHATS } from "../test/chat-seal";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

afterEach(() => {
  showSaveDialog.mockReset();
  showOpenDialog.mockReset();
});

describe("ProjectService path imports", () => {
  it.each([
    ["oversized.wav", "audio"],
    ["oversized.mid", "midi"],
  ] as const)("rejects %s from stat before reading", async (name, kind) => {
    const userData = await makeTempDir();
    const filePath = path.join(userData, name);
    await writeFile(filePath, Buffer.from([1]));
    await truncate(filePath, MAX_IMPORT_FILE_BYTES + 1);
    expect((await stat(filePath)).size).toBe(MAX_IMPORT_FILE_BYTES + 1);

    const service = createTestProjectService(userData);
    await service.initialize();
    const operation =
      kind === "audio"
        ? service.importAudioFromPath(filePath)
        : service.importMidiFromPath(filePath);

    await expect(operation).rejects.toThrow(/per-file import limit/i);
  });

  it.each([
    ["Wait….wav", /^assets\/Wait\.-\w{8}\.wav$/],
    ["Song (feat...).wav", /^assets\/Song-feat\.-\w{8}\.wav$/],
    ["TAKE.WAV", /^assets\/TAKE-\w{8}\.wav$/],
  ])("imports a file named %s", async (name, assetPath) => {
    const service = createTestProjectService(await makeTempDir());
    await service.initialize();
    const imported = await service.importAudioFromBytes(name, wavBytes(), 1);
    expect(imported.assetPath).toMatch(assetPath);
  });
});

describe("ProjectService exportSong", () => {
  it("writes WAV bytes when save dialog returns a path", async () => {
    const userData = await makeTempDir();
    const exportPath = path.join(await makeTempDir(), "bounce.wav");
    const service = createTestProjectService(userData);
    await service.initialize();
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: exportPath });

    service.showLastExport();
    expect(showItemInFolder).not.toHaveBeenCalled();

    const data = wavBytes(128);
    const result = await service.exportSong({} as never, "bounce.wav", "wav", data);

    expect(result).toBe(true);
    expect(new Uint8Array(await readFile(exportPath))).toEqual(data);
    service.showLastExport();
    expect(showItemInFolder).toHaveBeenCalledExactlyOnceWith(exportPath);
  });

  it("returns false when save dialog is canceled", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    showSaveDialog.mockResolvedValue({ canceled: true });

    const result = await service.exportSong({} as never, "bounce.wav", "wav", wavBytes());

    expect(result).toBe(false);
  });
});

describe("ProjectService exportWavStems", () => {
  it("writes stem files into the chosen directory", async () => {
    const userData = await makeTempDir();
    const exportDir = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [exportDir] });

    const bass = wavBytes(64);
    const drums = wavBytes(96);
    const result = await service.exportWavStems({} as never, [
      { fileName: "demo-bass.wav", data: bass },
      { fileName: "demo-drums.wav", data: drums },
    ]);

    expect(result).toBe(true);
    expect(new Uint8Array(await readFile(path.join(exportDir, "demo-bass.wav")))).toEqual(
      bass,
    );
    expect(new Uint8Array(await readFile(path.join(exportDir, "demo-drums.wav")))).toEqual(
      drums,
    );
  });

  it("returns false when directory picker is canceled", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    showOpenDialog.mockResolvedValue({ canceled: true });

    const result = await service.exportWavStems({} as never, [
      { fileName: "demo-bass.wav", data: wavBytes() },
    ]);

    expect(result).toBe(false);
  });
});

describe("ProjectService openPath", () => {
  it("opens a project even if the list of recent ones can't be written", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const directory = path.join(await makeTempDir(), "Other");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
    await service.saveAs({} as never, DEMO_PROJECT);
    await service.startNew();

    await rm(path.join(userData, "recent-projects.json"));
    await mkdir(path.join(userData, "recent-projects.json"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const opened = await service.openPath(path.join(directory, "project.composer"));
    expect(opened?.project.name).toBe("Other");
    expect(service.getCurrentProjectDirectory()).toBe(directory);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });
});

describe("ProjectService save", () => {
  it("counts a song as saved even if the list of recent ones can't be written", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const directory = path.join(await makeTempDir(), "Saved");
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
    await mkdir(path.join(userData, "recent-projects.json"));

    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await service.saveAs({} as never, DEMO_PROJECT)).toEqual({ saved: true, name: "Saved" });
    expect(await service.save({} as never, { ...DEMO_PROJECT, name: "Saved", tempo: 97 })).toMatchObject({
      saved: true,
    });
    const onDisk = await readFile(path.join(directory, "project.composer"), "utf8");
    expect(JSON.parse(onDisk)).toMatchObject({ project: { tempo: 97 } });
    logged.mockRestore();
  });
});

describe("ProjectService recent", () => {
  it("returns available projects in file order and filters missing paths", async () => {
    const userData = await makeTempDir();
    const existingFirst = path.join(await makeTempDir(), "first.composer-project");
    const existingSecond = path.join(await makeTempDir(), "second.composer-project");
    const missing = path.join(userData, "missing.composer-project");
    await mkdir(existingFirst, { recursive: true });
    await mkdir(existingSecond, { recursive: true });

    const recentPath = path.join(userData, "recent-projects.json");
    await writeFile(
      recentPath,
      JSON.stringify([
        {
          name: "First",
          filePath: existingFirst,
          openedAt: "2025-01-01T00:00:00.000Z",
        },
        {
          name: "Missing",
          filePath: missing,
          openedAt: "2025-01-02T00:00:00.000Z",
        },
        {
          name: "Second",
          filePath: existingSecond,
          openedAt: "2025-01-03T00:00:00.000Z",
        },
        { name: "Malformed", filePath: 123, openedAt: "2025-01-04T00:00:00.000Z" },
      ]),
    );

    const result = await new RecentProjects(userData).list();

    expect(result).toEqual([
      {
        name: "First",
        filePath: existingFirst,
        openedAt: "2025-01-01T00:00:00.000Z",
      },
      {
        name: "Second",
        filePath: existingSecond,
        openedAt: "2025-01-03T00:00:00.000Z",
      },
    ]);
  });

  it("remembers projects on a drive that is away", async () => {
    const userData = await makeTempDir();
    const recent = new RecentProjects(userData);
    const service = createTestProjectService(userData);
    await service.initialize();
    const parent = await makeTempDir();
    const saveTo = async (directory: string) => {
      showSaveDialog.mockResolvedValue({ canceled: false, filePath: path.join(parent, directory) });
      await service.saveAs({} as never, DEMO_PROJECT);
    };
    await saveTo("Drive");
    await rename(path.join(parent, "Drive"), path.join(parent, "Away"));
    await saveTo("Local");
    expect((await recent.list()).map(({ name }) => name)).toEqual(["Local"]);
    await rename(path.join(parent, "Away"), path.join(parent, "Drive"));
    expect((await recent.list()).map(({ name }) => name)).toEqual(["Local", "Drive"]);
  });

  it("leads back to the song before the open one, not to the open one", async () => {
    const service = createTestProjectService(await makeTempDir());
    await service.initialize();
    const parent = await makeTempDir();
    const saveTo = async (directory: string) => {
      showSaveDialog.mockResolvedValue({ canceled: false, filePath: path.join(parent, directory) });
      await service.saveAs({} as never, DEMO_PROJECT);
    };
    await saveTo("First");
    expect(await service.lastOther()).toBeNull();
    await saveTo("Second");
    expect((await service.lastOther())?.name).toBe("First");
  });

  it("limits results to 10 available projects after filtering", async () => {
    const userData = await makeTempDir();
    const projects = await Promise.all(
      Array.from({ length: 12 }, async (_, index) => {
        const filePath = path.join(await makeTempDir(), `project-${index}.composer-project`);
        await mkdir(filePath, { recursive: true });
        return {
          name: `Project ${index}`,
          filePath,
          openedAt: `2025-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
        };
      }),
    );

    await writeFile(
      path.join(userData, "recent-projects.json"),
      JSON.stringify(projects),
    );

    const result = await new RecentProjects(userData).list();

    expect(result).toHaveLength(10);
    expect(result.map((project) => project.name)).toEqual(
      projects.slice(0, 10).map((project) => project.name),
    );
  });

  it("returns an empty list for malformed recent files", async () => {
    const userData = await makeTempDir();
    await writeFile(path.join(userData, "recent-projects.json"), "{ not json");

    await expect(new RecentProjects(userData).list()).resolves.toEqual([]);
  });
});

describe("ProjectService asset operation serialization", () => {
  it("copies a complete concurrent staged write during Save As", async () => {
    const userData = await makeTempDir();
    const target = path.join(await makeTempDir(), "saved-project");
    const service = createTestProjectService(userData);
    await service.initialize();
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    const data = wavBytes(64 * 1024);
    const importPromise = service.importAudioFromBytes("take.wav", data, 1);
    const savePromise = service.saveAs({} as never, DEMO_PROJECT);
    const [imported, saved] = await Promise.all([importPromise, savePromise]);

    expect(saved).toEqual({ saved: true, name: "saved-project" });
    const copied = new Uint8Array(
      await readFile(path.join(target, imported.assetPath)),
    );
    expect(copied).toEqual(data);
  });

  it("migrates staged ownership and permits stale-token cleanup only for its asset", async () => {
    const userData = await makeTempDir();
    const target = path.join(await makeTempDir(), "saved-project");
    const service = createTestProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(),
      1,
    );
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });
    await service.saveAs({} as never, DEMO_PROJECT);
    await service.startNew();

    const copiedPath = path.join(target, imported.assetPath);
    await expect(readFile(copiedPath)).resolves.toBeInstanceOf(Buffer);

    await service.deleteStagedAsset(imported.assetPath, 2);
    await expect(readFile(copiedPath)).resolves.toBeInstanceOf(Buffer);

    // Generation 1 is stale now, but still identifies this exact staged asset.
    await service.deleteStagedAsset(imported.assetPath, 1);
    await expect(readFile(copiedPath)).rejects.toThrow();
  });
});

describe("ProjectService chat files", () => {
  it("never saves a chat into a project that opened after it", async () => {
    const service = createTestProjectService(await makeTempDir());
    const { projectGeneration } = await service.initialize();
    const chat = new ChatStore((task, generation) => service.withProjectFolder(task, generation), OWN_CHATS);
    const chatOf = (chatId: string) => ({ version: 1 as const, chatId, updatedAt: "", messages: [] });
    await chat.save(chatOf("old"), projectGeneration);
    await expect(chat.load()).resolves.toMatchObject({ chatId: "old" });

    // The save waits behind the switch, as one from a reply that is still coming in can.
    const next = service.startNew();
    await expect(chat.save(chatOf("old"), projectGeneration)).rejects.toThrow();
    await next;
    await expect(chat.load()).resolves.toBeNull();
  });

  it("takes the chat and its song states along when an unsaved song is saved", async () => {
    const userData = await makeTempDir();
    const target = path.join(await makeTempDir(), "Song");
    const replaced = path.join(target, ".composer-checkpoints", "old.composer");
    await mkdir(path.dirname(replaced), { recursive: true });
    await writeFile(replaced, "{}");
    const service = createTestProjectService(userData);
    await service.initialize();
    const chat = new ChatStore((task, generation) => service.withProjectFolder(task, generation), OWN_CHATS);
    await chat.saveCheckpoint("m1", DEMO_PROJECT);
    await chat.save({
      version: 1,
      chatId: DEMO_PROJECT.id,
      updatedAt: "2026-12-24T00:00:00.000Z",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Add bass" }] }],
    }, 1);

    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });
    await service.saveAs({} as never, DEMO_PROJECT);
    await service.startNew();
    await expect(chat.load()).resolves.toBeNull();

    await service.openPath(path.join(target, "project.composer"));
    await expect(chat.load()).resolves.toMatchObject({
      messages: [{ id: "m1" }],
      checkpointIds: ["m1"],
    });
    await expect(chat.loadCheckpoint("m1")).resolves.toEqual(DEMO_PROJECT);
  });
});
