import {
  mkdtemp,
  readFile,
  rm,
  stat,
  truncate,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { showSaveDialog, showOpenDialog } = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
  showOpenDialog: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: {
    showOpenDialog,
    showSaveDialog,
    showMessageBox: vi.fn(),
  },
  net: { fetch: vi.fn() },
}));

import { DEMO_PROJECT } from "../renderer/lib/project";
import { MAX_IMPORT_FILE_BYTES } from "../shared/import-limits";
import { ProjectService } from "./project-service";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-service-"));
  tempDirs.push(directory);
  return directory;
}

function wavBytes(size = 12): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WAVE"), 8);
  return bytes;
}

afterEach(async () => {
  showSaveDialog.mockReset();
  showOpenDialog.mockReset();
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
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

    const service = new ProjectService(userData);
    await service.initialize();
    const operation =
      kind === "audio"
        ? service.importAudioFromPath(filePath)
        : service.importMidiFromPath(filePath);

    await expect(operation).rejects.toThrow(/per-file import limit/i);
  });
});

describe("ProjectService exportWav", () => {
  it("writes WAV bytes when save dialog returns a path", async () => {
    const userData = await makeTempDir();
    const exportPath = path.join(await makeTempDir(), "bounce.wav");
    const service = new ProjectService(userData);
    await service.initialize();
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: exportPath });

    const data = wavBytes(128);
    const result = await service.exportWav({} as never, "bounce.wav", data);

    expect(result).toBe(true);
    expect(new Uint8Array(await readFile(exportPath))).toEqual(data);
  });

  it("returns false when save dialog is canceled", async () => {
    const userData = await makeTempDir();
    const service = new ProjectService(userData);
    await service.initialize();
    showSaveDialog.mockResolvedValue({ canceled: true });

    const result = await service.exportWav({} as never, "bounce.wav", wavBytes());

    expect(result).toBe(false);
  });
});

describe("ProjectService exportWavStems", () => {
  it("writes stem files into the chosen directory", async () => {
    const userData = await makeTempDir();
    const exportDir = await makeTempDir();
    const service = new ProjectService(userData);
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
    const service = new ProjectService(userData);
    await service.initialize();
    showOpenDialog.mockResolvedValue({ canceled: true });

    const result = await service.exportWavStems({} as never, [
      { fileName: "demo-bass.wav", data: wavBytes() },
    ]);

    expect(result).toBe(false);
  });
});

describe("ProjectService asset operation serialization", () => {
  it("copies a complete concurrent staged write during Save As", async () => {
    const userData = await makeTempDir();
    const target = path.join(await makeTempDir(), "saved-project");
    const service = new ProjectService(userData);
    await service.initialize();
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    const data = wavBytes(64 * 1024);
    const importPromise = service.importAudioFromBytes("take.wav", data, 1);
    const savePromise = service.saveAs({} as never, DEMO_PROJECT);
    const [imported, saved] = await Promise.all([importPromise, savePromise]);

    expect(saved).toEqual({ saved: true });
    const copied = new Uint8Array(
      await readFile(path.join(target, imported.assetPath)),
    );
    expect(copied).toEqual(data);
  });

  it("migrates staged ownership and permits stale-token cleanup only for its asset", async () => {
    const userData = await makeTempDir();
    const target = path.join(await makeTempDir(), "saved-project");
    const service = new ProjectService(userData);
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
