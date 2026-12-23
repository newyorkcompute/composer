import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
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

import { DEMO_PROJECT } from "../renderer/lib/project";
import { PREVIEW_MANIFEST_FILENAME } from "../shared/preview-manifest";
import { createTestProjectService } from "../test/project-service";
import {
  scanStaleWorkingProjectManifests,
  writePreviewManifest,
} from "./preview-manifest";
import { writeProjectAsset } from "./project-asset-write";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(directory);
  return directory;
}

function wavBytes(size = 12): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WAVE"), 8);
  return bytes;
}

async function currentAssetRoot(userData: string): Promise<string> {
  const workingRoot = path.join(userData, "working-projects");
  const dirs = await readdir(workingRoot);
  return path.join(workingRoot, dirs[0]!);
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

describe("ProjectService preview manifest IPC", () => {
  it("ignores stale and out-of-order sync/clear tokens", async () => {
    const userData = await makeTempDir("composer-preview-ipc-");
    const service = createTestProjectService(userData);
    await service.initialize();

    await service.syncPreviewManifest(
      { projectGeneration: 1, assets: ["assets/new.wav"] },
      5,
    );
    const manifestPath = path.join(
      await currentAssetRoot(userData),
      PREVIEW_MANIFEST_FILENAME,
    );
    expect(JSON.parse(await readFile(manifestPath, "utf8")).assets).toEqual([
      "assets/new.wav",
    ]);

    await service.syncPreviewManifest(
      { projectGeneration: 1, assets: ["assets/stale.wav"] },
      3,
    );
    expect(JSON.parse(await readFile(manifestPath, "utf8")).assets).toEqual([
      "assets/new.wav",
    ]);

    await service.clearPreviewManifest(4);
    expect(JSON.parse(await readFile(manifestPath, "utf8")).assets).toEqual([
      "assets/new.wav",
    ]);

    await service.clearPreviewManifest(6);
    await expect(access(manifestPath)).rejects.toThrow();
  });

  it("ignores sync for previous project generations after bump", async () => {
    const userData = await makeTempDir("composer-preview-gen-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const previousGeneration = service.getGeneration().projectGeneration;
    const previousRoot = await currentAssetRoot(userData);

    await service.syncPreviewManifest(
      { projectGeneration: previousGeneration, assets: ["assets/before.wav"] },
      1,
    );
    await service.startNew();
    const nextGeneration = service.getGeneration().projectGeneration;
    expect(nextGeneration).toBeGreaterThan(previousGeneration);

    const nextRoot = await currentAssetRoot(userData);
    expect(nextRoot).not.toBe(previousRoot);

    await service.syncPreviewManifest(
      { projectGeneration: previousGeneration, assets: ["assets/stale.wav"] },
      2,
    );

    await expect(
      access(path.join(nextRoot, PREVIEW_MANIFEST_FILENAME)),
    ).rejects.toThrow();
  });

  it("rejects preview manifest on confirmed discard only", async () => {
    const userData = await makeTempDir("composer-preview-discard-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const generation = service.getGeneration().projectGeneration;
    const assetRoot = await currentAssetRoot(userData);

    const imported = await service.importAudioFromBytes(
      "take.wav",
      wavBytes(),
      generation,
    );
    await service.syncPreviewManifest(
      { projectGeneration: generation, assets: [imported.assetPath] },
      1,
    );
    const assetPath = path.join(assetRoot, imported.assetPath);
    await expect(readFile(assetPath)).resolves.toBeDefined();

    showMessageBox.mockResolvedValue({ response: 0 });
    await expect(
      service.confirmDiscard({} as never, {
        hasActivePreview: true,
        hasUnsavedContent: false,
        projectGeneration: generation,
      }),
    ).resolves.toBe(false);
    await expect(readFile(assetPath)).resolves.toBeDefined();

    showMessageBox.mockResolvedValue({ response: 1 });
    await expect(
      service.confirmDiscard({} as never, {
        hasActivePreview: true,
        hasUnsavedContent: false,
        projectGeneration: generation,
      }),
    ).resolves.toBe(true);
    await expect(readFile(assetPath)).rejects.toThrow();
  });

  it("promptPreviewClose is single-flight", async () => {
    const userData = await makeTempDir("composer-preview-close-");
    const service = createTestProjectService(userData);
    await service.initialize();

    let resolvePrompt: (() => void) | undefined;
    showMessageBox.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePrompt = () => resolve({ response: 0 });
        }),
    );

    const first = service.promptPreviewClose({} as never);
    const second = service.promptPreviewClose({} as never);
    expect(showMessageBox).toHaveBeenCalledOnce();
    resolvePrompt?.();
    await Promise.all([first, second]);
  });

  it("migrates preview manifest on Save As", async () => {
    const userData = await makeTempDir("composer-preview-saveas-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const generation = service.getGeneration().projectGeneration;

    const imported = await service.importAudioFromBytes(
      "staged.wav",
      wavBytes(),
      generation,
    );
    await service.syncPreviewManifest(
      { projectGeneration: generation, assets: [imported.assetPath] },
      1,
    );

    const saveTarget = await makeTempDir("composer-preview-saveas-target-");
    showSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: saveTarget,
    });
    await service.saveAs({} as never, DEMO_PROJECT);

    const migratedManifest = path.join(saveTarget, PREVIEW_MANIFEST_FILENAME);
    expect(JSON.parse(await readFile(migratedManifest, "utf8")).assets).toEqual([
      imported.assetPath,
    ]);
  });

  it("completes Save As when the source preview manifest is corrupt", async () => {
    const userData = await makeTempDir("composer-preview-saveas-corrupt-");
    const service = createTestProjectService(userData);
    await service.initialize();
    const generation = service.getGeneration().projectGeneration;
    const assetRoot = await currentAssetRoot(userData);

    const imported = await service.importAudioFromBytes(
      "committed.wav",
      wavBytes(),
      generation,
    );
    await writeFile(
      path.join(assetRoot, PREVIEW_MANIFEST_FILENAME),
      "{ not-json",
      "utf8",
    );

    const saveTarget = await makeTempDir("composer-preview-saveas-corrupt-target-");
    showSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: saveTarget,
    });

    const result = await service.saveAs({} as never, {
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
          clips: [
            {
              id: "clip-audio",
              trackId: "trk-audio",
              name: "Take",
              startBeat: 0,
              durationBeats: 4,
              assetPath: imported.assetPath,
              sourceOffsetBeats: 0,
              gain: 1,
              fadeInBeats: 0,
              fadeOutBeats: 0,
              fadeInOffsetBeats: 0,
              fadeOutOffsetBeats: 0,
              fadeOutAnchorBeats: 0,
              locked: false,
            },
          ],
        },
      ],
    });

    expect(result).toMatchObject({ saved: true });
    await expect(readFile(path.join(saveTarget, imported.assetPath))).resolves.toBeDefined();
    await expect(readFile(path.join(saveTarget, PREVIEW_MANIFEST_FILENAME))).rejects.toThrow();
  });
});

describe("ProjectService bootstrap session notice", () => {
  it("returns stale cleanup exactly once through getGeneration", async () => {
    const userData = await makeTempDir("composer-bootstrap-notice-");
    const workingRoot = path.join(userData, "working-projects");
    await mkdir(workingRoot, { recursive: true });
    const staleRoot = path.join(workingRoot, "stale-session");
    await mkdir(staleRoot, { recursive: true });
    await writeProjectAsset(staleRoot, "assets/orphan.wav", new Uint8Array([1]));
    await writePreviewManifest(staleRoot, {
      projectGeneration: 1,
      assets: ["assets/orphan.wav"],
    });

    const service = createTestProjectService(userData);
    const initialized = await service.initialize();
    expect(initialized.discardedStalePreview).toBe(true);
    expect(initialized.stalePreviewAssetsRemoved).toBe(1);

    const firstGet = service.getGeneration();
    expect(firstGet).toEqual({
      projectGeneration: 1,
      viewState: { browserOpen: true },
      discardedStalePreview: true,
      stalePreviewAssetsRemoved: 1,
    });

    const secondGet = service.getGeneration();
    expect(secondGet).toEqual({
      projectGeneration: 1,
      viewState: { browserOpen: true },
    });
  });

  it("does not surface a stale notice for corrupt-only cleanup", async () => {
    const userData = await makeTempDir("composer-bootstrap-corrupt-");
    const workingRoot = path.join(userData, "working-projects");
    await mkdir(workingRoot, { recursive: true });
    const staleRoot = path.join(workingRoot, "corrupt-session");
    await mkdir(staleRoot, { recursive: true });
    await writeFile(
      path.join(staleRoot, ".composer-preview-manifest.json"),
      "{ not-json",
      "utf8",
    );

    const service = createTestProjectService(userData);
    const initialized = await service.initialize();
    expect(initialized.discardedStalePreview).toBe(false);
    expect(initialized.stalePreviewAssetsRemoved).toBe(0);

    const firstGet = service.getGeneration();
    expect(firstGet.discardedStalePreview).toBe(false);
    expect(firstGet.stalePreviewAssetsRemoved).toBe(0);
  });
});

describe("scanStaleWorkingProjectManifests", () => {
  it("cleans stale working roots but excludes the current root and symlink dirs", async () => {
    const userData = await makeTempDir("composer-stale-scan-");
    const workingRoot = path.join(userData, "working-projects");
    await mkdir(workingRoot, { recursive: true });

    const staleRoot = path.join(workingRoot, "stale-project");
    const currentRoot = path.join(workingRoot, "current-project");
    await mkdir(staleRoot, { recursive: true });
    await mkdir(currentRoot, { recursive: true });
    await writeProjectAsset(staleRoot, "assets/orphan.wav", new Uint8Array([1]));
    await writePreviewManifest(staleRoot, {
      projectGeneration: 1,
      assets: ["assets/orphan.wav"],
    });
    await writeFile(path.join(staleRoot, "notes.txt"), "keep me", "utf8");

    const outside = await makeTempDir("composer-stale-outside-");
    const linkTarget = path.join(outside, "linked-root");
    await mkdir(linkTarget, { recursive: true });
    await symlink(linkTarget, path.join(workingRoot, "linked-root"));

    const result = await scanStaleWorkingProjectManifests(userData, currentRoot);
    expect(result.discardedStalePreview).toBe(true);
    expect(result.removedAssetCount).toBe(1);
    await expect(
      access(path.join(staleRoot, "assets/orphan.wav")),
    ).rejects.toThrow();
    await expect(readFile(path.join(staleRoot, "notes.txt"), "utf8")).resolves.toBe(
      "keep me",
    );
    await expect(access(linkTarget)).resolves.toBeUndefined();
  });
});
