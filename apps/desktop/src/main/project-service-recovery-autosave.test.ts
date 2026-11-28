import {
  mkdtemp,
  readFile,
  rm,
} from "node:fs/promises";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";

import os from "node:os";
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

import { DEMO_PROJECT, type AudioClip, type Project } from "../renderer/lib/project";
import { ProjectService } from "./project-service";
import {
  PROJECT_FILENAME,
  RECOVERY_MANIFEST_FILENAME,
} from "./recovery-autosave";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-service-recovery-"));
  tempDirs.push(directory);
  return directory;
}

function wavBytes(size = 12): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WAVE"), 8);
  return bytes;
}

function audioClip(assetPath: string): AudioClip {
  return {
    id: "clip-audio",
    trackId: "trk-audio",
    name: "Take",
    startBeat: 0,
    durationBeats: 4,
    assetPath,
    sourceOffsetBeats: 0,
    gain: 1,
    fadeInBeats: 0,
    fadeOutBeats: 0,
    fadeInOffsetBeats: 0,
    fadeOutOffsetBeats: 0,
    fadeOutAnchorBeats: 0,
    locked: false,
  };
}

function projectWithAudio(assetPath: string): Project {
  return {
    ...DEMO_PROJECT,
    tracks: [
      ...DEMO_PROJECT.tracks,
      {
        id: "trk-audio",
        name: "Audio",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        sends: createDefaultTrackSends(),
        clips: [audioClip(assetPath)],
      },
    ],
  };
}

afterEach(async () => {
  showMessageBox.mockReset();
  showSaveDialog.mockReset();
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("ProjectService recovery autosave integration", () => {
  it("leaves manual save behavior unchanged while autosave stays incremental", async () => {
    const userData = await makeTempDir();
    const service = new ProjectService(userData);
    await service.initialize();

    const imported = await service.importAudioFromBytes(
      "manual-save.wav",
      wavBytes(64),
      1,
    );
    const project = projectWithAudio(imported.assetPath);

    const recoveryRoot = path.join(userData, "recovery");
    await service.autosave(project);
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
    const service = new ProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(32),
      1,
    );
    const project = projectWithAudio(imported.assetPath);
    await service.autosave(project);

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
    const service = new ProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(48),
      1,
    );
    const project = projectWithAudio(imported.assetPath);
    await service.autosave(project);

    showMessageBox.mockResolvedValue({ response: 0 });
    const restored = await service.loadRecovery({} as never);
    expect(restored?.project.name).toBe(project.name);

    const updatedProject = { ...project, name: "Recovered Session" };
    await service.autosave(updatedProject);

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
    const service = new ProjectService(userData);
    await service.initialize();
    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(48),
      1,
    );
    const project = projectWithAudio(imported.assetPath);
    await service.autosave(project);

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
