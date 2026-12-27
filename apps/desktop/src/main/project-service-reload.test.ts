import { mkdtemp, readFile, rename, rm } from "node:fs/promises";
import os from "node:os";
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

import { DEMO_PROJECT } from "@composer/song";
import { createTestProjectService } from "../test/project-service";
import type { ProjectService } from "./project-service";
import { PROJECT_FILENAME } from "./recovery-autosave";

const WINDOW = {} as never;

let root: string;
let songFile: string;
let service: ProjectService;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "composer-reload-"));
  const directory = path.join(root, "song");
  songFile = path.join(directory, PROJECT_FILENAME);
  service = createTestProjectService(path.join(root, "user-data"));
  await service.initialize();
  // The first page load, with nothing to recover.
  expect(await service.loadRecovery(WINDOW)).toBeNull();
  showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
  await service.saveAs(WINDOW, DEMO_PROJECT);
});

afterEach(async () => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

describe("ProjectService after the page reloads", () => {
  it("gives the page the open song, so the next save can't empty it", async () => {
    const reopened = await service.loadRecovery(WINDOW);

    expect(reopened?.project.tracks).toHaveLength(DEMO_PROJECT.tracks.length);
    expect(reopened?.isUnsaved).toBeUndefined();
  });

  it("offers changes first that could not be saved into the project", async () => {
    await rename(songFile, `${songFile}.away`);
    const { projectGeneration } = service.getGeneration();
    await expect(
      service.autosave({ ...DEMO_PROJECT, tempo: 97 }, projectGeneration),
    ).rejects.toThrow();
    await rename(`${songFile}.away`, songFile);
    showMessageBox.mockResolvedValue({ response: 0 });

    const recovered = await service.loadRecovery(WINDOW);

    expect(recovered).toMatchObject({ isUnsaved: true, project: { tempo: 97 } });
  });

  it("lets go of a song that it can't read again, instead of saving over it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const saved = await readFile(songFile, "utf8");
    await rm(songFile);

    const opened = await service.loadRecovery(WINDOW);

    expect(opened?.project.tracks).toEqual([]);
    showSaveDialog.mockResolvedValue({ canceled: true });
    expect(await service.save(WINDOW, opened!.project)).toBeNull();
    expect(saved).toContain(DEMO_PROJECT.tracks[0]!.name);
    await expect(readFile(songFile)).rejects.toThrow();
  });
});
