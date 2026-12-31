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
import { IPC_CHANNELS } from "../shared/ipc";
import { fakeProjectWindow } from "../test/ipc-handlers";
import type { ProjectService } from "./project-service";
import type { ProjectWindowState } from "./project-window";

const makeTempDir = tempDirMaker();

/** A song without a project, so its changes have nowhere to go. */
const NOT_SAVED = { save: async () => false };

/** What the page was told, in order. */
function windowWith(
  service: ProjectService,
  state: Partial<ProjectWindowState>,
  pendingChanges = NOT_SAVED,
) {
  const { window, send, showError } = fakeProjectWindow({ projectService: service }, { state, pendingChanges });
  return { window, state: window.state, send, showError, told: () => send.mock.calls.map(([channel]) => channel) };
}

afterEach(() => {
  showMessageBox.mockReset();
});

describe("openRecentProject", () => {
  it("opens without asking when the changes are saved into their project", async () => {
    const service = createTestProjectService(await makeTempDir());
    await service.initialize();
    const opened = { projectGeneration: 2 } as never;
    vi.spyOn(service, "openPath").mockResolvedValue(opened);

    const { window, send } = windowWith(service, { projectContentDirty: true }, { save: async () => true });
    await openRecentProject(window, "/song/project.composer");

    expect(showMessageBox).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.projectOpened, opened);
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
    const openPath = vi.spyOn(service, "openPath");

    const { window, told } = windowWith(service, { dirtyProjectGeneration: 1, previewActive: true });
    const opened = await openRecentProject(window, path.join(projectDir, PROJECT_FILENAME));

    expect(opened).toBe(false);
    expect(told()).toEqual([]);
    expect(openPath).not.toHaveBeenCalled();
  });

  it("notifies renderer before openPath and still clears preview when open fails", async () => {
    const userData = await makeTempDir("composer-open-recent-fail-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const generation = service.getGeneration().projectGeneration;

    showMessageBox.mockResolvedValue({ response: 1 });
    vi.spyOn(service, "openPath").mockRejectedValue(new Error("bad project"));

    const { window, told, send, showError } = windowWith(service, { dirtyProjectGeneration: 1, previewActive: true });
    const opened = await openRecentProject(window, path.join(await makeTempDir("missing-"), PROJECT_FILENAME));

    expect(opened).toBe(false);
    expect(told()).toEqual([IPC_CHANNELS.previewDiscardedByMain]);
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.previewDiscardedByMain, {
      projectGeneration: generation,
    });
    expect(showError).toHaveBeenCalledOnce();
  });

  it("clears previewActive before openPath and preserves content dirty on failure", async () => {
    const userData = await makeTempDir("composer-open-recent-dirty-");
    const service = createTestProjectService(userData);
    await service.initialize();
    showMessageBox.mockResolvedValue({ response: 1 });
    const { window, state } = windowWith(service, {
      dirtyProjectGeneration: 1,
      previewActive: true,
      projectContentDirty: true,
    });

    vi.spyOn(service, "openPath").mockRejectedValue(new Error("bad project"));

    await openRecentProject(window, path.join(await makeTempDir("missing-"), PROJECT_FILENAME));

    expect(state.previewActive).toBe(false);
    expect(state.previewActiveSuppressed).toBe(true);
    expect(state.projectContentDirty).toBe(true);
  });

  it("preserves newer content dirty=true updates during deferred open on failure", async () => {
    const userData = await makeTempDir("composer-open-recent-deferred-dirty-");
    const service = createTestProjectService(userData);
    await service.initialize();
    showMessageBox.mockResolvedValue({ response: 1 });
    const { window, state } = windowWith(service, { dirtyProjectGeneration: 1, previewActive: true, projectContentDirty: false });

    vi.spyOn(service, "openPath").mockImplementation(async () => {
      state.projectContentDirty = true;
      state.dirtySequence = 3;
      throw new Error("bad project");
    });

    await openRecentProject(window, path.join(await makeTempDir("missing-"), PROJECT_FILENAME));

    expect(state.projectContentDirty).toBe(true);
    expect(state.previewActive).toBe(false);
  });

  it("preserves newer content dirty=false updates during deferred open on failure", async () => {
    const userData = await makeTempDir("composer-open-recent-deferred-clean-");
    const service = createTestProjectService(userData);
    await service.initialize();
    showMessageBox.mockResolvedValue({ response: 1 });
    const { window, state } = windowWith(service, { dirtyProjectGeneration: 1, previewActive: true, projectContentDirty: true });

    vi.spyOn(service, "openPath").mockImplementation(async () => {
      state.projectContentDirty = false;
      state.dirtySequence = 4;
      throw new Error("bad project");
    });

    await openRecentProject(window, path.join(await makeTempDir("missing-"), PROJECT_FILENAME));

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
    const { window, state, told, send } = windowWith(service, {
      dirtyProjectGeneration: 1,
      previewActive: true,
      projectContentDirty: true,
    });

    const opened = await openRecentProject(window, filePath);

    expect(opened).toBe(true);
    expect(told()).toEqual([IPC_CHANNELS.previewDiscardedByMain, IPC_CHANNELS.projectOpened]);
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.previewDiscardedByMain, {
      projectGeneration: generation,
    });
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

    const { window, told } = windowWith(service, { dirtyProjectGeneration: 1, projectContentDirty: true, previewActive: false });
    await openRecentProject(window, filePath);

    expect(told()).toEqual([IPC_CHANNELS.projectOpened]);
  });
});
