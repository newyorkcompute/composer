import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
import type { ProjectViewState } from "../shared/project-view-state";
import type { ProjectService } from "./project-service";
import { VIEW_STATE_FILENAME } from "./project-view-state";
import { PROJECT_FILENAME } from "./recovery-autosave";

const OPEN: ProjectViewState = { browserOpen: true, snapMode: "1/16" };
const CLOSED: ProjectViewState = { browserOpen: false, snapMode: "1/8" };

let root: string;

/** Each launch shares the user data directory, like quitting and reopening the app. */
async function launch(): Promise<ProjectService> {
  const service = createTestProjectService(path.join(root, "user-data"));
  await service.initialize();
  return service;
}

async function saveAs(service: ProjectService, name: string): Promise<string> {
  const directory = path.join(root, name);
  showSaveDialog.mockResolvedValue({ canceled: false, filePath: directory });
  await service.saveAs({} as never, DEMO_PROJECT);
  return path.join(directory, PROJECT_FILENAME);
}

function currentGeneration(service: ProjectService): number {
  return service.getGeneration().projectGeneration;
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "composer-view-state-"));
});

afterEach(async () => {
  vi.resetAllMocks();
  await rm(root, { recursive: true, force: true });
});

describe("ProjectService view state", () => {
  it("restores the sidebar and Snap after a relaunch without changing the project file", async () => {
    const service = await launch();
    const filePath = await saveAs(service, "song");
    const before = await readFile(filePath, "utf8");

    await service.setViewState(CLOSED, currentGeneration(service));

    expect(await readFile(filePath, "utf8")).toBe(before);
    expect((await (await launch()).openPath(filePath))?.viewState).toEqual(CLOSED);
  });

  it("remembers a different state for each project", async () => {
    const service = await launch();
    const first = await saveAs(service, "first");
    await service.setViewState(CLOSED, currentGeneration(service));
    await service.startNew();
    const second = await saveAs(service, "second");

    expect((await service.openPath(first))?.viewState).toEqual(CLOSED);
    expect((await service.openPath(second))?.viewState).toEqual(OPEN);
  });

  it("carries the state of an unsaved project into its first save", async () => {
    const service = await launch();
    await service.setViewState(CLOSED, currentGeneration(service));
    const filePath = await saveAs(service, "song");

    expect((await (await launch()).openPath(filePath))?.viewState).toEqual(CLOSED);
  });

  it("starts new projects with the default, whatever the last project used", async () => {
    const service = await launch();
    await service.setViewState(CLOSED, currentGeneration(service));

    expect((await service.startNew()).viewState).toEqual(OPEN);
  });

  it("restores the state of a recovered project", async () => {
    const service = await launch();
    await service.setViewState(CLOSED, currentGeneration(service));
    await service.autosave(DEMO_PROJECT, service.getGeneration().projectGeneration);
    showMessageBox.mockResolvedValue({ response: 0 });

    const recovered = await (await launch()).loadRecovery({} as never);

    expect(recovered?.viewState).toEqual(CLOSED);
  });

  it("recovers a change made after the last autosave", async () => {
    const service = await launch();
    await service.autosave(DEMO_PROJECT, service.getGeneration().projectGeneration);
    await service.setViewState(CLOSED, currentGeneration(service));
    showMessageBox.mockResolvedValue({ response: 0 });

    const recovered = await (await launch()).loadRecovery({} as never);

    expect(recovered?.viewState).toEqual(CLOSED);
  });

  it("ignores a change that arrives after another project was opened", async () => {
    const service = await launch();
    const filePath = await saveAs(service, "song");
    const staleGeneration = currentGeneration(service);
    await service.openPath(filePath);

    await service.setViewState(CLOSED, staleGeneration);

    expect((await service.openPath(filePath))?.viewState).toEqual(OPEN);
  });

  it("opens a song that was saved before Snap was", async () => {
    const service = await launch();
    const filePath = await saveAs(service, "song");
    await writeFile(path.join(root, "song", VIEW_STATE_FILENAME), '{"browserOpen":false}');

    expect((await service.openPath(filePath))?.viewState).toEqual({ ...OPEN, browserOpen: false });
  });

  it.each(["{ not json", '{"browserOpen":"no"}'])(
    "opens with the default when the saved state is %s",
    async (contents) => {
      const service = await launch();
      const filePath = await saveAs(service, "song");
      await writeFile(path.join(root, "song", VIEW_STATE_FILENAME), contents);

      expect((await service.openPath(filePath))?.viewState).toEqual(OPEN);
    },
  );
});
