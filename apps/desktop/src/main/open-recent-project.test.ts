import { writeFile } from "node:fs/promises";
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
import { openRecentProject } from "./open-recent-project";
import { tempDirMaker } from "../test/temp-dirs";
import { createAppState } from "../test/ipc-handlers";

const makeTempDir = tempDirMaker();

/** A song without a project, so its changes have nowhere to go. */
const NOT_SAVED = { save: async () => false };

afterEach(() => {
  showMessageBox.mockReset();
});

describe("openRecentProject", () => {
  it("opens without asking when the changes are saved into their project", async () => {
    const service = createTestProjectService(await makeTempDir());
    await service.initialize();
    const opened = { projectGeneration: 2 } as never;
    vi.spyOn(service, "openPath").mockResolvedValue(opened);
    const notifyProjectOpened = vi.fn();

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: createAppState({ projectContentDirty: true }),
      pendingChanges: { save: async () => true },
      filePath: "/song/project.composer",
      notifyPreviewDiscarded: vi.fn(),
      notifyProjectOpened,
      dialogError: vi.fn(),
    });

    expect(showMessageBox).not.toHaveBeenCalled();
    expect(notifyProjectOpened).toHaveBeenCalledWith(opened);
  });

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
      appState: createAppState({ dirtyProjectGeneration: 1, previewActive: true }),
      pendingChanges: NOT_SAVED,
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
      appState: createAppState({ dirtyProjectGeneration: 1, previewActive: true }),
      pendingChanges: NOT_SAVED,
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
    const state = createAppState({
      dirtyProjectGeneration: 1,
      previewActive: true,
      projectContentDirty: true,
    });

    vi.spyOn(service, "openPath").mockRejectedValue(new Error("bad project"));

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      pendingChanges: NOT_SAVED,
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
    const state = createAppState({ dirtyProjectGeneration: 1, previewActive: true, projectContentDirty: false });

    vi.spyOn(service, "openPath").mockImplementation(async () => {
      state.projectContentDirty = true;
      state.dirtySequence = 3;
      throw new Error("bad project");
    });

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      pendingChanges: NOT_SAVED,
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
    const state = createAppState({ dirtyProjectGeneration: 1, previewActive: true, projectContentDirty: true });

    vi.spyOn(service, "openPath").mockImplementation(async () => {
      state.projectContentDirty = false;
      state.dirtySequence = 4;
      throw new Error("bad project");
    });

    await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      pendingChanges: NOT_SAVED,
      filePath: path.join(await makeTempDir("missing-"), PROJECT_FILENAME),
      notifyPreviewDiscarded: vi.fn(),
      notifyProjectOpened: vi.fn(),
      dialogError: vi.fn(),
    });

    expect(state.projectContentDirty).toBe(false);
    expect(state.previewActive).toBe(false);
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
    const state = createAppState({
      dirtyProjectGeneration: 1,
      previewActive: true,
      projectContentDirty: true,
    });

    const opened = await openRecentProject({
      mainWindow: {} as never,
      projectService: service,
      appState: state,
      pendingChanges: NOT_SAVED,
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
      appState: createAppState({ dirtyProjectGeneration: 1, projectContentDirty: true, previewActive: false }),
      pendingChanges: NOT_SAVED,
      filePath,
      notifyPreviewDiscarded,
      notifyProjectOpened,
      dialogError: vi.fn(),
    });

    expect(notifyPreviewDiscarded).not.toHaveBeenCalled();
    expect(notifyProjectOpened).toHaveBeenCalledOnce();
  });
});
