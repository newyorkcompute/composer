import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { accessMock } = vi.hoisted(() => ({
  accessMock: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
    showMessageBox: vi.fn(),
  },
  net: { fetch: vi.fn() },
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    access: accessMock,
  };
});

import { createTestProjectService } from "../test/project-service";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-recent-"));
  tempDirs.push(directory);
  return directory;
}

afterEach(async () => {
  accessMock.mockReset();
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("ProjectService recent concurrency", () => {
  it("checks project path availability concurrently", async () => {
    const userData = await makeTempDir();
    const projects = [
      { name: "A", filePath: "/path/a", openedAt: "2025-01-01T00:00:00.000Z" },
      { name: "B", filePath: "/path/b", openedAt: "2025-01-02T00:00:00.000Z" },
      { name: "C", filePath: "/path/c", openedAt: "2025-01-03T00:00:00.000Z" },
    ];
    await writeFile(
      path.join(userData, "recent-projects.json"),
      JSON.stringify(projects),
    );

    const pending = new Map<string, () => void>();
    accessMock.mockImplementation((filePath) => {
      const key = String(filePath);
      return new Promise<void>((resolve) => {
        pending.set(key, resolve);
      });
    });

    const service = createTestProjectService(userData);
    const recentPromise = service.recent();

    await vi.waitFor(() => {
      expect(pending.size).toBe(3);
    });

    for (const resolve of pending.values()) {
      resolve();
    }

    await expect(recentPromise).resolves.toEqual(projects);
  });
});
