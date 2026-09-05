import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { dialog, type BrowserWindow } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  isPathInsideRoot,
  SampleLibraryService,
} from "./sample-library-service";

vi.mock("electron", () => ({
  dialog: {
    showOpenDialog: vi.fn(),
  },
}));

beforeEach(() => {
  vi.mocked(dialog.showOpenDialog).mockReset();
});

describe("isPathInsideRoot", () => {
  const root = path.resolve("/Users/me/Samples");

  it("accepts the root itself and nested files", () => {
    expect(isPathInsideRoot(root, root)).toBe(true);
    expect(
      isPathInsideRoot(root, path.join(root, "Drums", "kick.wav")),
    ).toBe(true);
  });

  it("rejects paths outside the root", () => {
    expect(
      isPathInsideRoot(root, path.resolve("/Users/me/Other/kick.wav")),
    ).toBe(false);
    expect(
      isPathInsideRoot(root, path.join(root, "..", "Other", "kick.wav")),
    ).toBe(false);
  });
});

describe("SampleLibraryService path gating", () => {
  it("rejects a cached entry replaced by a symlink outside its root", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-library-"),
    );
    const root = path.join(directory, "Samples");
    const sample = path.join(root, "kick.wav");
    const outside = path.join(directory, "outside.wav");

    try {
      await mkdir(root);
      await writeFile(outside, new Uint8Array([0x52, 0x49, 0x46, 0x46]));
      await writeFile(sample, new Uint8Array([0x52, 0x49, 0x46, 0x46]));
      await writeFile(
        path.join(directory, "sample-library.json"),
        JSON.stringify({
          roots: [
            {
              path: root,
              name: "Samples",
              addedAt: new Date(0).toISOString(),
            },
          ],
        }),
      );

      const service = new SampleLibraryService(directory);
      const scan = await service.listEntries();
      expect(scan.entries).toHaveLength(1);

      await unlink(sample);
      await symlink(outside, sample);

      await expect(service.readFile(scan.entries[0].id)).rejects.toThrow(
        "outside registered library folders",
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("SampleLibraryService roots", () => {
  it("replaces a nested child root when its parent is added", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-roots-"),
    );
    const parent = path.join(directory, "Samples");
    const child = path.join(parent, "Drums");

    try {
      await mkdir(child, { recursive: true });
      vi.mocked(dialog.showOpenDialog)
        .mockResolvedValueOnce({ canceled: false, filePaths: [child] })
        .mockResolvedValueOnce({ canceled: false, filePaths: [parent] });

      const service = new SampleLibraryService(directory);
      await service.addRoot({} as BrowserWindow);
      await service.addRoot({} as BrowserWindow);
      const canonicalParent = await realpath(parent);

      await expect(service.listRoots()).resolves.toEqual([
        expect.objectContaining({ path: canonicalParent, name: "Samples" }),
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("deduplicates entries from legacy nested roots", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-roots-"),
    );
    const parent = path.join(directory, "Samples");
    const child = path.join(parent, "Drums");
    const sample = path.join(child, "kick.wav");

    try {
      await mkdir(child, { recursive: true });
      await writeFile(sample, new Uint8Array([0x52, 0x49, 0x46, 0x46]));
      await writeFile(
        path.join(directory, "sample-library.json"),
        JSON.stringify({
          roots: [
            { path: parent, name: "Samples", addedAt: new Date(0).toISOString() },
            { path: child, name: "Drums", addedAt: new Date(0).toISOString() },
          ],
        }),
      );

      const service = new SampleLibraryService(directory);
      const scan = await service.listEntries();
      const canonicalSample = await realpath(sample);

      expect(scan.entries).toHaveLength(1);
      expect(scan.entries[0].absolutePath).toBe(canonicalSample);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
