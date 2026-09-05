import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_FINETUNE_TRAINING_FILE_BYTES } from "@composer/desktop/shared/music-finetune-constants";

const { showOpenDialog } = vi.hoisted(() => ({
  showOpenDialog: vi.fn(),
}));

vi.mock("electron", () => ({
  dialog: {
    showOpenDialog,
  },
}));

describe("pickFinetuneTrainingFiles", () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    showOpenDialog.mockReset();
  });

  afterEach(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function writeTempMp3(name = "take.mp3"): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "composer-finetune-picker-"));
    tempDirs.push(dir);
    const filePath = path.join(dir, name);
    const bytes = Uint8Array.from([
      0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);
    await writeFile(filePath, bytes);
    return filePath;
  }

  it("returns null when the dialog is cancelled", async () => {
    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    await expect(
      pickFinetuneTrainingFiles({} as never),
    ).resolves.toBeNull();
  });

  it("dedupes canonical paths and validates mime from bytes", async () => {
    const filePath = await writeTempMp3();
    showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: [filePath, filePath],
    });
    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    const files = await pickFinetuneTrainingFiles({} as never);
    expect(files).toHaveLength(1);
    expect(files?.[0]?.mimeType).toBe("audio/mpeg");
  });

  it("rejects files above the 30 MB finetune limit before reading", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "composer-finetune-picker-"));
    tempDirs.push(dir);
    const filePath = path.join(dir, "big.mp3");
    const bytes = new Uint8Array(MAX_FINETUNE_TRAINING_FILE_BYTES + 1);
    bytes[0] = 0x49;
    bytes[1] = 0x44;
    bytes[2] = 0x33;
    await writeFile(filePath, bytes);
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] });
    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    await expect(pickFinetuneTrainingFiles({} as never)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/30 MB/),
    });
  });

  it("rejects symlink-selected training files", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "composer-finetune-picker-"));
    tempDirs.push(dir);
    const realFile = path.join(dir, "real.mp3");
    await writeFile(
      realFile,
      Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
    );
    const linkPath = path.join(dir, "linked.mp3");
    await symlink(realFile, linkPath);
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [linkPath] });
    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    await expect(pickFinetuneTrainingFiles({} as never)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/symbolic link|regular file/),
    });
  });

  it("sanitizes realpath failures without leaking absolute paths", async () => {
    const secretPath = "/Users/secret/training/take.mp3";
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [secretPath] });

    vi.resetModules();
    vi.doMock("node:fs/promises", async (importOriginal) => {
      const actual = await importOriginal<typeof import("node:fs/promises")>();
      return {
        ...actual,
        realpath: vi.fn(async () => {
          throw Object.assign(new Error(`ENOENT: no such file or directory, realpath '${secretPath}'`), {
            code: "ENOENT",
          });
        }),
      };
    });

    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    const rejection = pickFinetuneTrainingFiles({} as never);
    await expect(rejection).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.not.stringContaining(secretPath),
    });
    await expect(rejection).rejects.toMatchObject({
      message: '"take.mp3" could not be read for training.',
    });

    vi.doUnmock("node:fs/promises");
    vi.resetModules();
  });

  it("sanitizes open failures without leaking absolute paths", async () => {
    const secretPath = "/Users/secret/training/take.mp3";
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [secretPath] });

    vi.resetModules();
    vi.doMock("node:fs/promises", async (importOriginal) => {
      const actual = await importOriginal<typeof import("node:fs/promises")>();
      return {
        ...actual,
        open: vi.fn(async () => {
          throw Object.assign(new Error(`EACCES: permission denied, open '${secretPath}'`), {
            code: "EACCES",
          });
        }),
      };
    });

    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    const rejection = pickFinetuneTrainingFiles({} as never);
    await expect(rejection).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: '"take.mp3" could not be read for training.',
    });
    await expect(rejection).rejects.toMatchObject({
      message: expect.not.stringContaining(secretPath),
    });

    vi.doUnmock("node:fs/promises");
    vi.resetModules();
  });

  it("rejects cumulative upload size before reading additional files", async () => {
    vi.resetModules();
    vi.doMock("@composer/desktop/shared/music-finetune-constants", async (importOriginal) => {
      const actual = await importOriginal<
        typeof import("@composer/desktop/shared/music-finetune-constants")
      >();
      return {
        ...actual,
        MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES: 20,
        MAX_FINETUNE_TRAINING_FILE_BYTES: 15,
      };
    });

    const dir = await mkdtemp(path.join(os.tmpdir(), "composer-finetune-picker-"));
    tempDirs.push(dir);
    const firstPath = path.join(dir, "one.mp3");
    const secondPath = path.join(dir, "two.mp3");
    await writeFile(
      firstPath,
      Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x02]),
    );
    await writeFile(
      secondPath,
      Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03, 0x04]),
    );
    showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: [firstPath, secondPath],
    });

    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    await expect(pickFinetuneTrainingFiles({} as never)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/in-memory upload limit/),
    });

    vi.doUnmock("@composer/desktop/shared/music-finetune-constants");
    vi.resetModules();
  });

  it("throws MusicCancelledError when aborted before reading files", async () => {
    const filePath = await writeTempMp3();
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] });
    const controller = new AbortController();
    controller.abort();
    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    await expect(
      pickFinetuneTrainingFiles({} as never, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "MusicCancelledError" });
  });

  it("throws MusicCancelledError when aborted during file read", async () => {
    vi.resetModules();
    const controller = new AbortController();
    const filePath = await writeTempMp3();

    vi.doMock("node:fs/promises", async (importOriginal) => {
      const actual = await importOriginal<typeof import("node:fs/promises")>();
      return {
        ...actual,
        open: async (...args: Parameters<typeof actual.open>) => {
          const handle = await actual.open(...args);
          const originalRead = handle.read.bind(handle);
          let readCount = 0;
          return Object.assign(handle, {
            read: async (...readArgs: Parameters<typeof handle.read>) => {
              readCount += 1;
              if (readCount === 1) {
                controller.abort();
              }
              const result = await originalRead(...readArgs);
              if (result.bytesRead !== null && result.bytesRead > 1) {
                return { bytesRead: 1 };
              }
              return result;
            },
          });
        },
      };
    });

    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] });
    const { pickFinetuneTrainingFiles } = await import("./music-finetune-training-picker");
    await expect(
      pickFinetuneTrainingFiles({} as never, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "MusicCancelledError" });

    vi.doUnmock("node:fs/promises");
    vi.resetModules();
  });
});
