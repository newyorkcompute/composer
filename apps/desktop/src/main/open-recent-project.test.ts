import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { showMessageBox } = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
    showMessageBox,
  },
  net: { fetch: vi.fn() },
}));

import { DEMO_PROJECT } from "@composer/song";
import { createProjectFile } from "@composer/song/project-file";
import { PROJECT_FILENAME } from "./recovery-autosave";
import { createTestProjectService } from "../test/project-service";
import { openRecentProject, markPreviewDiscardedOnMain } from "./open-recent-project";
import type { MainAppState } from "./ipc/types";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(directory);
  return directory;
}

function appState(overrides: Partial<MainAppState> = {}): MainAppState {
  return {
    projectContentDirty: false,
    previewActive: false,
    previewActiveSuppressed: false,
    dirtyProjectGeneration: 1,
    dirtySequence: 0,
    forceClose: false,
    quitting: false,
    menuCanUndo: false,
    menuCanRedo: false,
    ...overrides,
  };
}

afterEach(async () => {
  showMessageBox.mockReset();
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("openRecentProject", () => {
  it("does not notify renderer or open when discard is cancelled", async () => {
    const userData = await makeTempDir("composer-open-recent-cancel-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const projectDir = await makeTempDir("composer-open-recent-project-");
    await writeFile(
      path.join(projectDir, PROJECT_FILENAME),
      JSON.stringify(createProjectFile(DEMO_PROJECT)),
      "utf8",
    );

    showMessageBox.mockResolvedValue({ response: 0 });
    const notifyPreviewDiscarded = vi.fn();
    const notifyProjectOpened = vi.fn();
    const openPath = vi.spyOn(service, "openPath");

    const opened = await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: appState({ previewActive: true }),
      filePath: path.join(projectDir, PROJECT_FILENAME),
      notifyPreviewDiscarded,
      notifyProjectOpened,
      dialogError: vi.fn(),
    });

    expect(opened).toBe(false);
    expect(notifyPreviewDiscarded).not.toHaveBeenCalled();
    expect(notifyProjectOpened).not.toHaveBeenCalled();
    expect(openPath).not.toHaveBeenCalled();
  });

  it("notifies renderer before openPath and still clears preview when open fails", async () => {
    const userData = await makeTempDir("composer-open-recent-fail-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const generation = service.getGeneration().projectGeneration;

    showMessageBox.mockResolvedValue({ response: 1 });
    const order: string[] = [];
    const notifyPreviewDiscarded = vi.fn(() => {
      order.push("previewDiscarded");
    });
    const notifyProjectOpened = vi.fn();
    vi.spyOn(service, "openPath").mockRejectedValue(new Error("bad project"));
    const dialogError = vi.fn();

    const opened = await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: appState({ previewActive: true }),
      filePath: path.join(await makeTempDir("missing-"), PROJECT_FILENAME),
      notifyPreviewDiscarded,
      notifyProjectOpened,
      dialogError,
    });

    expect(opened).toBe(false);
    expect(order).toEqual(["previewDiscarded"]);
    expect(notifyPreviewDiscarded).toHaveBeenCalledWith({
      projectGeneration: generation,
    });
    expect(notifyProjectOpened).not.toHaveBeenCalled();
    expect(dialogError).toHaveBeenCalledOnce();
  });

  it("clears previewActive before openPath and preserves content dirty on failure", async () => {
    const userData = await makeTempDir("composer-open-recent-dirty-");
    const service = createTestProjectService(userData);
    await service.initialize();
    showMessageBox.mockResolvedValue({ response: 1 });
    const state = appState({
      previewActive: true,
      projectContentDirty: true,
    });

    vi.spyOn(service, "openPath").mockRejectedValue(new Error("bad project"));

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      filePath: path.join(await makeTempDir("missing-"), PROJECT_FILENAME),
      notifyPreviewDiscarded: vi.fn(),
      notifyProjectOpened: vi.fn(),
      dialogError: vi.fn(),
    });

    expect(state.previewActive).toBe(false);
    expect(state.previewActiveSuppressed).toBe(true);
    expect(state.projectContentDirty).toBe(true);
  });

  it("preserves newer content dirty=true updates during deferred open on failure", async () => {
    const userData = await makeTempDir("composer-open-recent-deferred-dirty-");
    const service = createTestProjectService(userData);
    await service.initialize();
    showMessageBox.mockResolvedValue({ response: 1 });
    const state = appState({ previewActive: true, projectContentDirty: false });

    vi.spyOn(service, "openPath").mockImplementation(async () => {
      state.projectContentDirty = true;
      state.dirtySequence = 3;
      throw new Error("bad project");
    });

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      filePath: path.join(await makeTempDir("missing-"), PROJECT_FILENAME),
      notifyPreviewDiscarded: vi.fn(),
      notifyProjectOpened: vi.fn(),
      dialogError: vi.fn(),
    });

    expect(state.projectContentDirty).toBe(true);
    expect(state.previewActive).toBe(false);
  });

  it("preserves newer content dirty=false updates during deferred open on failure", async () => {
    const userData = await makeTempDir("composer-open-recent-deferred-clean-");
    const service = createTestProjectService(userData);
    await service.initialize();
    showMessageBox.mockResolvedValue({ response: 1 });
    const state = appState({ previewActive: true, projectContentDirty: true });

    vi.spyOn(service, "openPath").mockImplementation(async () => {
      state.projectContentDirty = false;
      state.dirtySequence = 4;
      throw new Error("bad project");
    });

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      filePath: path.join(await makeTempDir("missing-"), PROJECT_FILENAME),
      notifyPreviewDiscarded: vi.fn(),
      notifyProjectOpened: vi.fn(),
      dialogError: vi.fn(),
    });

    expect(state.projectContentDirty).toBe(false);
    expect(state.previewActive).toBe(false);
  });

  it("does not block close with preview prompt after failed open with discarded preview", () => {
    const state = appState({
      previewActive: false,
      previewActiveSuppressed: true,
      projectContentDirty: true,
    });

    expect(state.previewActive).toBe(false);
    expect(state.projectContentDirty).toBe(true);
  });

  it("marks preview discarded on main immediately after confirm", () => {
    const state = appState({ previewActive: true });
    markPreviewDiscardedOnMain(state);
    expect(state.previewActive).toBe(false);
    expect(state.previewActiveSuppressed).toBe(true);
  });

  it("emits previewDiscarded before projectOpened on success", async () => {
    const userData = await makeTempDir("composer-open-recent-success-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const generation = service.getGeneration().projectGeneration;
    const projectDir = await makeTempDir("composer-open-recent-target-");
    const filePath = path.join(projectDir, PROJECT_FILENAME);
    await writeFile(
      filePath,
      JSON.stringify(createProjectFile(DEMO_PROJECT)),
      "utf8",
    );

    showMessageBox.mockResolvedValue({ response: 1 });
    const order: string[] = [];
    const notifyPreviewDiscarded = vi.fn(() => {
      order.push("previewDiscarded");
    });
    const notifyProjectOpened = vi.fn(() => {
      order.push("projectOpened");
    });
    const state = appState({
      previewActive: true,
      projectContentDirty: true,
    });

    const opened = await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      filePath,
      notifyPreviewDiscarded,
      notifyProjectOpened,
      dialogError: vi.fn(),
    });

    expect(opened).toBe(true);
    expect(order).toEqual(["previewDiscarded", "projectOpened"]);
    expect(notifyPreviewDiscarded).toHaveBeenCalledWith({
      projectGeneration: generation,
    });
    expect(notifyProjectOpened).toHaveBeenCalledOnce();
    expect(state.projectContentDirty).toBe(false);
    expect(state.previewActive).toBe(false);
    expect(state.previewActiveSuppressed).toBe(false);
  });

  it("skips previewDiscarded when no preview is active", async () => {
    const userData = await makeTempDir("composer-open-recent-clean-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const projectDir = await makeTempDir("composer-open-recent-clean-target-");
    const filePath = path.join(projectDir, PROJECT_FILENAME);
    await writeFile(
      filePath,
      JSON.stringify(createProjectFile(DEMO_PROJECT)),
      "utf8",
    );

    showMessageBox.mockResolvedValue({ response: 1 });
    const notifyPreviewDiscarded = vi.fn();
    const notifyProjectOpened = vi.fn();

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: appState({ projectContentDirty: true, previewActive: false }),
      filePath,
      notifyPreviewDiscarded,
      notifyProjectOpened,
      dialogError: vi.fn(),
    });

    expect(notifyPreviewDiscarded).not.toHaveBeenCalled();
    expect(notifyProjectOpened).toHaveBeenCalledOnce();
  });
});
