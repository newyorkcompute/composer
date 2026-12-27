import {
  readFile
} from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { showMessageBox, showSaveDialog } = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  showSaveDialog: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: class BrowserWindow {},
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog,
    showMessageBox,
  },
  net: { fetch: vi.fn() },
}));

import { createTestProjectService } from "../test/project-service";
import {
  PROJECT_FILENAME,
  RECOVERY_MANIFEST_FILENAME,
} from "./recovery-autosave";
import { audioClip, projectWithAudioClips, wavBytes } from "../test/audio-project";
import { tempDirMaker } from "../test/temp-dirs";

const makeTempDir = tempDirMaker();

afterEach(() => {
  showMessageBox.mockReset();
  showSaveDialog.mockReset();
});

describe("ProjectService recovery autosave integration", () => {
  it("leaves manual save behavior unchanged while autosave stays incremental", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();

    const imported = await service.importAudioFromBytes(
      "manual-save.wav",
      wavBytes(64),
      1,
    );
    const project = projectWithAudioClips(audioClip(imported.assetPath));

    const recoveryRoot = path.join(userData, "recovery");
    await service.autosave(project, service.getGeneration().projectGeneration);
    expect(await readFile(path.join(recoveryRoot, imported.assetPath))).toBeTruthy();

    const saveTarget = path.join(await makeTempDir(), "saved-project");
    showSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: saveTarget,
    });
    await service.saveAs({} as never, project);

    expect(await readFile(path.join(saveTarget, imported.assetPath))).toBeTruthy();
    await expect(readFile(path.join(recoveryRoot, PROJECT_FILENAME))).rejects.toThrow();
  });

  it("clears recovery manifest files when recovery is discarded after save", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(32),
      1,
    );
    const project = projectWithAudioClips(audioClip(imported.assetPath));
    await service.autosave(project, service.getGeneration().projectGeneration);

    const recoveryRoot = path.join(userData, "recovery");
    expect(
      await readFile(path.join(recoveryRoot, RECOVERY_MANIFEST_FILENAME), "utf8"),
    ).toBeTruthy();

    const saveTarget = path.join(await makeTempDir(), "saved-project");
    showSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: saveTarget,
    });
    await service.saveAs({} as never, project);

    await expect(
      readFile(path.join(recoveryRoot, RECOVERY_MANIFEST_FILENAME), "utf8"),
    ).rejects.toThrow();
  });

  it("restores recovery in place and allows subsequent autosave without clearing recovery", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(48),
      1,
    );
    const project = projectWithAudioClips(audioClip(imported.assetPath));
    await service.autosave(project, service.getGeneration().projectGeneration);

    showMessageBox.mockResolvedValue({ response: 0 });
    const restored = await service.loadRecovery({} as never);
    expect(restored?.project.name).toBe(project.name);

    const updatedProject = { ...project, name: "Recovered Session" };
    await service.autosave(updatedProject, service.getGeneration().projectGeneration);

    const recoveryRoot = path.join(userData, "recovery");
    expect(
      JSON.parse(
        await readFile(path.join(recoveryRoot, PROJECT_FILENAME), "utf8"),
      ).project.name,
    ).toBe("Recovered Session");
    expect(
      new Uint8Array(
        await readFile(path.join(recoveryRoot, imported.assetPath)),
      ),
    ).toEqual(wavBytes(48));
  });

  it("shows the recovery dialog only once when loadRecovery is called concurrently", async () => {
    const userData = await makeTempDir();
    const service = createTestProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(48),
      1,
    );
    const project = projectWithAudioClips(audioClip(imported.assetPath));
    await service.autosave(project, service.getGeneration().projectGeneration);

    let resolveDialog: (value: { response: number }) => void = () => {};
    const dialogGate = new Promise<{ response: number }>((resolve) => {
      resolveDialog = resolve;
    });
    showMessageBox.mockReturnValue(dialogGate);

    const first = service.loadRecovery({} as never);
    const second = service.loadRecovery({} as never);

    await vi.waitFor(() => {
      expect(showMessageBox).toHaveBeenCalledOnce();
    });

    resolveDialog({ response: 0 });
    const [restoredFirst, restoredSecond] = await Promise.all([first, second]);

    expect(showMessageBox).toHaveBeenCalledOnce();
    expect(restoredFirst?.project.name).toBe(project.name);
    expect(restoredSecond?.project.name).toBe(project.name);
    expect(restoredSecond).toBe(restoredFirst);
  });
});
