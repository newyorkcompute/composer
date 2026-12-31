import { mkdir, readFile, symlink } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { showSaveDialog, showMessageBox } = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
  showMessageBox: vi.fn(),
}));

vi.mock("electron", () => ({
  dialog: { showSaveDialog, showMessageBox },
  net: { fetch: vi.fn() },
}));

import { DEMO_PROJECT } from "@composer/song";
import { tempDirMaker } from "../test/temp-dirs";
import { createTestProjectService } from "../test/project-service";
import { OpenProjectFolders } from "./open-project-folders";
import { ProjectOpenElsewhereError, type ProjectService } from "./project-service";
import { PROJECT_FILENAME } from "./recovery-autosave";
import { windowsToRecover } from "./recovery-folders";

const makeTempDir = tempDirMaker();
const parent = {} as never;
let userData: string;

/** Two windows of one Composer. */
async function openTwo() {
  const folders = new OpenProjectFolders();
  const show = [vi.fn(), vi.fn()];
  const services = show.map((showWindow, index) =>
    createTestProjectService(userData, { number: index + 1, folders, show: showWindow }),
  );
  for (const [index, service] of services.entries()) await service.initialize({ isFirst: index === 0 });
  return { first: services[0]!, second: services[1]!, showFirst: show[0]!, showSecond: show[1]! };
}

async function saveInto(service: ProjectService, folder: string, tempo = 120) {
  showSaveDialog.mockResolvedValue({ canceled: false, filePath: folder });
  await service.saveAs(parent, { ...DEMO_PROJECT, tempo });
  return path.join(folder, PROJECT_FILENAME);
}

const tempoIn = async (file: string) => JSON.parse(await readFile(file, "utf8")).project.tempo;
const generationOf = (service: ProjectService) => service.getGeneration().projectGeneration;

beforeEach(async () => {
  userData = await makeTempDir();
  showMessageBox.mockReset().mockResolvedValue({ response: 0 });
});

describe("two windows", () => {
  it("save each song into its own project", async () => {
    const { first, second } = await openTwo();
    const one = await saveInto(first, path.join(userData, "One"), 90);
    const two = await saveInto(second, path.join(userData, "Two"), 100);

    await first.autosave({ ...DEMO_PROJECT, tempo: 91 }, generationOf(first));
    await second.autosave({ ...DEMO_PROJECT, tempo: 101 }, generationOf(second));

    expect([await tempoIn(one), await tempoIn(two)]).toEqual([91, 101]);
  });

  it("recover each unsaved song in a window of its own", async () => {
    const before = await openTwo();
    await before.first.autosave({ ...DEMO_PROJECT, tempo: 91 }, generationOf(before.first));
    await before.second.autosave({ ...DEMO_PROJECT, tempo: 101 }, generationOf(before.second));
    expect(await windowsToRecover(userData)).toEqual([1, 2]);

    const { first, second } = await openTwo();
    expect((await first.loadRecovery(parent))?.project.tempo).toBe(91);
    expect((await second.loadRecovery(parent))?.project.tempo).toBe(101);
  });

  it("leave nothing to recover from a window whose changes were discarded", async () => {
    const { first, second } = await openTwo();
    await first.autosave(DEMO_PROJECT, generationOf(first));
    await second.autosave(DEMO_PROJECT, generationOf(second));
    await second.discardChanges();
    expect(await windowsToRecover(userData)).toEqual([1]);
  });

  it("never have one project open twice", async () => {
    const { first, second, showFirst } = await openTwo();
    const folder = path.join(userData, "One");
    const file = await saveInto(first, folder);
    const generation = generationOf(second);
    const link = path.join(userData, "Link");
    await symlink(folder, link);

    expect(await second.openPath(file)).toBeNull();
    expect(await second.openPath(path.join(link, PROJECT_FILENAME))).toBeNull();
    expect(showFirst).toHaveBeenCalledTimes(2);
    expect(generationOf(second)).toBe(generation);
    expect(second.getCurrentProjectDirectory()).toBeNull();
    // The window that has it can still load it again.
    expect(await first.openPath(file)).not.toBeNull();
  });

  it("refuse to save over the project in the other one", async () => {
    const { first, second } = await openTwo();
    const folder = path.join(userData, "One");
    const file = await saveInto(first, folder, 90);
    await expect(saveInto(second, folder, 150)).rejects.toThrow(ProjectOpenElsewhereError);
    expect(await tempoIn(file)).toBe(90);
    expect(second.getCurrentProjectDirectory()).toBeNull();
  });

  it("free a project once its window closes or moves on", async () => {
    const { first, second } = await openTwo();
    const file = await saveInto(first, path.join(userData, "One"));
    await first.startNew();
    expect(await second.openPath(file)).not.toBeNull();
    await second.close({ hasLostChanges: false });
    expect(await first.openPath(file)).not.toBeNull();
  });

  it("offer the way back only to a project that is not open", async () => {
    const { first, second } = await openTwo();
    await mkdir(path.join(userData, "Songs"));
    await saveInto(first, path.join(userData, "Songs", "Older"));
    await first.startNew();
    expect((await second.lastOther())?.name).toBe("Older");
    await saveInto(first, path.join(userData, "Songs", "Newer"));
    expect((await second.lastOther())?.name).toBe("Older");
  });

  it("drop work that still runs for a window that closed", async () => {
    const { first } = await openTwo();
    const generation = generationOf(first);
    await first.close({ hasLostChanges: false });
    expect(await first.autosave(DEMO_PROJECT, generation)).toMatchObject({ isInProject: false });
    expect(await windowsToRecover(userData)).toEqual([]);
  });
});
