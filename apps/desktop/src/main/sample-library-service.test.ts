import {
  mkdir,
  mkdtemp,
  readFile,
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

import type { SampleLibraryScanProgress } from "../shared/sample-library";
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

  it("removes hidden nested roots with their visible parent", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-roots-"),
    );
    const parent = path.join(directory, "Samples");
    const child = path.join(parent, "Drums");
    const storePath = path.join(directory, "sample-library.json");

    try {
      await mkdir(child, { recursive: true });
      await writeFile(
        storePath,
        JSON.stringify({
          roots: [
            { path: parent, name: "Samples", addedAt: new Date(0).toISOString() },
            { path: child, name: "Drums", addedAt: new Date(0).toISOString() },
          ],
        }),
      );

      const service = new SampleLibraryService(directory);
      await expect(service.removeRoot(await realpath(parent))).resolves.toEqual(
        [],
      );
      const persisted = JSON.parse(await readFile(storePath, "utf8")) as {
        roots: unknown[];
      };
      expect(persisted.roots).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("preserves concurrent root additions", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-roots-"),
    );
    const drums = path.join(directory, "Drums");
    const bass = path.join(directory, "Bass");

    try {
      await Promise.all([mkdir(drums), mkdir(bass)]);
      vi.mocked(dialog.showOpenDialog)
        .mockResolvedValueOnce({ canceled: false, filePaths: [drums] })
        .mockResolvedValueOnce({ canceled: false, filePaths: [bass] });

      const service = new SampleLibraryService(directory);
      await Promise.all([
        service.addRoot({} as BrowserWindow),
        service.addRoot({} as BrowserWindow),
      ]);

      const roots = await service.listRoots();
      expect(roots.map((root) => root.name).sort()).toEqual(["Bass", "Drums"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("ignores missing persisted roots", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-roots-"),
    );
    const valid = path.join(directory, "Samples");

    try {
      await mkdir(valid);
      await writeFile(
        path.join(directory, "sample-library.json"),
        JSON.stringify({
          roots: [
            { path: valid, name: "Old name", addedAt: new Date(0).toISOString() },
            {
              path: path.join(directory, "Missing"),
              name: "Missing",
              addedAt: new Date(0).toISOString(),
            },
          ],
        }),
      );

      const service = new SampleLibraryService(directory);
      await expect(service.listRoots()).resolves.toEqual([
        expect.objectContaining({
          path: await realpath(valid),
          name: "Samples",
        }),
      ]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("preserves unavailable roots during another root mutation", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-roots-"),
    );
    const available = path.join(directory, "Available");
    const unavailable = path.join(directory, "Unmounted");
    const added = path.join(directory, "Added");
    const storePath = path.join(directory, "sample-library.json");

    try {
      await Promise.all([mkdir(available), mkdir(added)]);
      await writeFile(
        storePath,
        JSON.stringify({
          roots: [
            {
              path: available,
              name: "Available",
              addedAt: new Date(0).toISOString(),
            },
            {
              path: unavailable,
              name: "Unmounted",
              addedAt: new Date(0).toISOString(),
            },
          ],
        }),
      );
      vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({
        canceled: false,
        filePaths: [added],
      });

      const service = new SampleLibraryService(directory);
      await service.addRoot({} as BrowserWindow);
      const persisted = JSON.parse(await readFile(storePath, "utf8")) as {
        roots: Array<{ path: string }>;
      };

      expect(persisted.roots.map((root) => root.path)).toContain(unavailable);
      expect(persisted.roots.map((root) => root.path)).toContain(
        await realpath(added),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("serializes forced scans", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-roots-"),
    );
    const root = path.join(directory, "Samples");

    try {
      await mkdir(root);
      await writeFile(
        path.join(directory, "sample-library.json"),
        JSON.stringify({
          roots: [
            { path: root, name: "Samples", addedAt: new Date(0).toISOString() },
          ],
        }),
      );

      const service = new SampleLibraryService(directory);
      const mutableService = service as unknown as {
        scanRoot(
          rootPath: string,
          maxEntries: number,
        ): Promise<{ entries: []; truncated: boolean }>;
      };
      let activeScans = 0;
      let maxActiveScans = 0;
      mutableService.scanRoot = async () => {
        activeScans += 1;
        maxActiveScans = Math.max(maxActiveScans, activeScans);
        await new Promise((resolve) => setTimeout(resolve, 10));
        activeScans -= 1;
        return { entries: [], truncated: false };
      };

      await Promise.all([
        service.listEntries(true),
        service.listEntries(true),
        service.listEntries(true),
      ]);

      expect(maxActiveScans).toBe(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("SampleLibraryService scan progress", () => {
  async function writeLibrary(
    directory: string,
    roots: Array<{ path: string; name: string }>,
  ): Promise<void> {
    await writeFile(
      path.join(directory, "sample-library.json"),
      JSON.stringify({
        roots: roots.map((root) => ({
          ...root,
          addedAt: new Date(0).toISOString(),
        })),
      }),
    );
  }

  function expectMonotonic(progress: SampleLibraryScanProgress[]): void {
    let indexed = 0;
    let found = 0;
    for (const update of progress) {
      expect(update.indexed).toBeGreaterThanOrEqual(indexed);
      expect(update.found).toBeGreaterThanOrEqual(found);
      indexed = update.indexed;
      found = update.found;
      if (update.total !== null) {
        expect(update.indexed).toBeLessThanOrEqual(update.total);
        expect(update.found).toBeLessThanOrEqual(update.total);
      }
    }
  }

  it("reports a count before the total, then finishes at the file count", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-progress-"),
    );
    const root = path.join(directory, "Samples");

    try {
      await mkdir(root);
      for (const name of ["a.wav", "b.wav", "c.wav"]) {
        await writeFile(
          path.join(root, name),
          new Uint8Array([0x52, 0x49, 0x46, 0x46]),
        );
      }
      await writeLibrary(directory, [{ path: root, name: "Samples" }]);

      const service = new SampleLibraryService(directory);
      const progress: SampleLibraryScanProgress[] = [];
      const scan = await service.listEntries(false, (update) => {
        progress.push(update);
      });

      expect(scan.entries).toHaveLength(3);
      expect(progress.some((update) => update.total === null && update.found > 0)).toBe(
        true,
      );
      const firstKnownTotal = progress.find((update) => update.total !== null);
      expect(firstKnownTotal?.indexed).toBeLessThan(firstKnownTotal?.total ?? 0);
      expect(progress.at(-1)).toEqual({ indexed: 3, found: 3, total: 3 });
      expectMonotonic(progress);

      progress.length = 0;
      await service.listEntries(false, (update) => {
        progress.push(update);
      });
      expect(progress).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("keeps the total unknown until every folder has been listed", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-progress-"),
    );
    const drums = path.join(directory, "Drums");
    const bass = path.join(directory, "Bass");

    try {
      await mkdir(drums);
      await mkdir(bass);
      await writeFile(
        path.join(drums, "kick.wav"),
        new Uint8Array([0x52, 0x49, 0x46, 0x46]),
      );
      await writeFile(
        path.join(bass, "sub.wav"),
        new Uint8Array([0x52, 0x49, 0x46, 0x46]),
      );
      await writeLibrary(directory, [
        { path: drums, name: "Drums" },
        { path: bass, name: "Bass" },
      ]);

      const service = new SampleLibraryService(directory);
      const progress: SampleLibraryScanProgress[] = [];
      const scan = await service.listEntries(true, (update) => {
        progress.push(update);
      });

      expect(scan.entries).toHaveLength(2);
      const firstKnownTotal = progress.find((update) => update.total !== null);
      expect(firstKnownTotal?.total).toBe(2);
      expect(firstKnownTotal?.indexed).toBeLessThan(2);
      expect(progress.at(-1)).toEqual({ indexed: 2, found: 2, total: 2 });
      expectMonotonic(progress);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("stops reporting progress after the library changes mid-scan", async () => {
    const directory = await mkdtemp(
      path.join(os.tmpdir(), "composer-sample-progress-"),
    );
    const root = path.join(directory, "Samples");

    try {
      await mkdir(root);
      await writeLibrary(directory, [{ path: root, name: "Samples" }]);

      const service = new SampleLibraryService(directory);
      const mutableService = service as unknown as {
        scanRoot(
          rootPath: string,
          maxEntries: number,
          onProgress?: (progress: {
            found: number;
            built: number;
            listed: boolean;
          }) => void,
        ): Promise<{ entries: []; truncated: boolean }>;
      };
      mutableService.scanRoot = async (_rootPath, _maxEntries, onProgress) => {
        onProgress?.({ found: 4, built: 0, listed: false });
        await service.removeRoot(root);
        onProgress?.({ found: 4, built: 4, listed: true });
        return { entries: [], truncated: false };
      };

      const progress: SampleLibraryScanProgress[] = [];
      await service.listEntries(true, (update) => {
        progress.push(update);
      });

      expect(progress).toEqual([{ indexed: 0, found: 4, total: null }]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
