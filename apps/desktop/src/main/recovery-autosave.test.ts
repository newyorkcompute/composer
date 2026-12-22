import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT, type AudioClip, type Project } from "../renderer/lib/project";
import { writeProjectAsset } from "./project-asset-write";
import {
  ASSETS_DIRECTORY,
  collectReferencedAudioAssetPaths,
  parseRecoveryAssetManifest,
  planRecoveryAssetSync,
  PROJECT_FILENAME,
  readRecoveryAssetManifest,
  RECOVERY_MANIFEST_FILENAME,
  RecoveryAutosaveError,
  runRecoveryAutosave,
  type AssetFingerprint,
} from "./recovery-autosave";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-recovery-"));
  tempDirs.push(directory);
  return directory;
}

function wavBytes(size = 12): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WAVE"), 8);
  return bytes;
}

function audioClip(assetPath: string, id = "clip-audio"): AudioClip {
  return {
    id,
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

function projectWithAudioClips(...clips: AudioClip[]): Project {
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
        clips,
      },
    ],
  };
}

async function writeAsset(
  assetRoot: string,
  relativePath: string,
  data: Uint8Array,
): Promise<void> {
  await writeProjectAsset(assetRoot, relativePath, data);
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("collectReferencedAudioAssetPaths", () => {
  it("collects normalized audio clip asset paths", () => {
    const project = projectWithAudioClips(
      audioClip("assets/take-a.wav", "clip-a"),
      audioClip("assets/take-b.wav", "clip-b"),
    );

    expect(collectReferencedAudioAssetPaths(project)).toEqual([
      "assets/take-a.wav",
      "assets/take-b.wav",
    ]);
  });
});

describe("parseRecoveryAssetManifest", () => {
  it("accepts a valid manifest", () => {
    expect(
      parseRecoveryAssetManifest({
        version: 1,
        assets: {
          "assets/take.wav": { size: 12, mtimeMs: 100 },
        },
      }),
    ).toEqual({
      version: 1,
      assets: { "assets/take.wav": { size: 12, mtimeMs: 100 } },
    });
  });

  it.each([
    null,
    {},
    { version: 2, assets: {} },
    { version: 1, assets: null },
    { version: 1, assets: { "../escape.wav": { size: 1, mtimeMs: 1 } } },
    { version: 1, assets: { "assets/take.wav": { size: "12", mtimeMs: 1 } } },
  ])("rejects malformed manifest %#", (raw) => {
    expect(parseRecoveryAssetManifest(raw)).toBeNull();
  });
});

describe("planRecoveryAssetSync", () => {
  const fingerprint = (size: number, mtimeMs: number): AssetFingerprint => ({
    size,
    mtimeMs,
  });

  it("plans first-time copies for every referenced asset", () => {
    const plan = planRecoveryAssetSync({
      referencedPaths: ["assets/a.wav", "assets/b.wav"],
      sourceFingerprints: new Map([
        ["assets/a.wav", fingerprint(10, 1)],
        ["assets/b.wav", fingerprint(20, 2)],
      ]),
      recoveryFingerprints: new Map(),
      manifest: null,
      inPlace: false,
    });

    expect(plan.copyPaths).toEqual(["assets/a.wav", "assets/b.wav"]);
    expect(plan.prunePaths).toEqual([]);
  });

  it("skips copies when source, recovery, and manifest all match", () => {
    const plan = planRecoveryAssetSync({
      referencedPaths: ["assets/a.wav"],
      sourceFingerprints: new Map([["assets/a.wav", fingerprint(10, 1)]]),
      recoveryFingerprints: new Map([["assets/a.wav", fingerprint(10, 99)]]),
      manifest: {
        version: 1,
        assets: { "assets/a.wav": fingerprint(10, 1) },
      },
      inPlace: false,
    });

    expect(plan.copyPaths).toEqual([]);
    expect(plan.prunePaths).toEqual([]);
  });

  it("plans a copy when the source fingerprint changes", () => {
    const plan = planRecoveryAssetSync({
      referencedPaths: ["assets/a.wav"],
      sourceFingerprints: new Map([["assets/a.wav", fingerprint(10, 2)]]),
      recoveryFingerprints: new Map([["assets/a.wav", fingerprint(10, 99)]]),
      manifest: {
        version: 1,
        assets: { "assets/a.wav": fingerprint(10, 1) },
      },
      inPlace: false,
    });

    expect(plan.copyPaths).toEqual(["assets/a.wav"]);
  });

  it("plans a copy when recovery is missing even if the manifest matches", () => {
    const plan = planRecoveryAssetSync({
      referencedPaths: ["assets/a.wav"],
      sourceFingerprints: new Map([["assets/a.wav", fingerprint(10, 1)]]),
      recoveryFingerprints: new Map(),
      manifest: {
        version: 1,
        assets: { "assets/a.wav": fingerprint(10, 1) },
      },
      inPlace: false,
    });

    expect(plan.copyPaths).toEqual(["assets/a.wav"]);
  });

  it("never copies in place even when fingerprints differ", () => {
    const plan = planRecoveryAssetSync({
      referencedPaths: ["assets/a.wav"],
      sourceFingerprints: new Map([["assets/a.wav", fingerprint(10, 2)]]),
      recoveryFingerprints: new Map([["assets/a.wav", fingerprint(10, 1)]]),
      manifest: null,
      inPlace: true,
    });

    expect(plan.copyPaths).toEqual([]);
    expect(plan.nextManifest.assets["assets/a.wav"]).toEqual(fingerprint(10, 2));
  });

  it("never deletes in place, since undo can bring audio back", () => {
    const plan = planRecoveryAssetSync({
      referencedPaths: ["assets/a.wav"],
      sourceFingerprints: new Map([["assets/a.wav", fingerprint(10, 1)]]),
      recoveryFingerprints: new Map([
        ["assets/a.wav", fingerprint(10, 1)],
        ["assets/removed-take.wav", fingerprint(10, 1)],
      ]),
      manifest: null,
      inPlace: true,
    });

    expect(plan.prunePaths).toEqual([]);
  });

  it("plans pruning for unreferenced recovery and manifest assets", () => {
    const plan = planRecoveryAssetSync({
      referencedPaths: ["assets/keep.wav"],
      sourceFingerprints: new Map([["assets/keep.wav", fingerprint(10, 1)]]),
      recoveryFingerprints: new Map([
        ["assets/keep.wav", fingerprint(10, 1)],
        ["assets/stale.wav", fingerprint(5, 1)],
      ]),
      manifest: {
        version: 1,
        assets: {
          "assets/keep.wav": fingerprint(10, 1),
          "assets/manifest-only.wav": fingerprint(7, 1),
        },
      },
      inPlace: false,
    });

    expect(plan.prunePaths).toEqual([
      "assets/manifest-only.wav",
      "assets/stale.wav",
    ]);
  });
});

describe("runRecoveryAutosave", () => {
  it("copies referenced assets on the first autosave", async () => {
    const userData = await makeTempDir();
    const assetRoot = path.join(userData, "working");
    const recoveryRoot = path.join(userData, "recovery");
    const assetPath = "assets/take.wav";
    const data = wavBytes(64);
    await writeAsset(assetRoot, assetPath, data);

    const project = projectWithAudioClips(audioClip(assetPath));
    await runRecoveryAutosave(project, assetRoot, recoveryRoot);

    expect(
      new Uint8Array(
        await readFile(path.join(recoveryRoot, assetPath)),
      ),
    ).toEqual(data);
    expect(await readRecoveryAssetManifest(recoveryRoot)).toEqual({
      version: 1,
      assets: {
        [assetPath]: expect.objectContaining({ size: data.byteLength }),
      },
    });
  });

  it("does not recopy unchanged assets on repeated autosave", async () => {
    const userData = await makeTempDir();
    const assetRoot = path.join(userData, "working");
    const recoveryRoot = path.join(userData, "recovery");
    const assetPath = "assets/take.wav";
    await writeAsset(assetRoot, assetPath, wavBytes(64));

    const project = projectWithAudioClips(audioClip(assetPath));
    await runRecoveryAutosave(project, assetRoot, recoveryRoot);

    const copyAsset = vi.fn(async () => undefined);
    await runRecoveryAutosave(project, assetRoot, recoveryRoot, { copyAsset });

    expect(copyAsset).not.toHaveBeenCalled();
  });

  it("syncs newly referenced and changed assets", async () => {
    const userData = await makeTempDir();
    const assetRoot = path.join(userData, "working");
    const recoveryRoot = path.join(userData, "recovery");
    const firstPath = "assets/first.wav";
    const secondPath = "assets/second.wav";
    await writeAsset(assetRoot, firstPath, wavBytes(32));
    await writeAsset(assetRoot, secondPath, wavBytes(48));

    const initialProject = projectWithAudioClips(audioClip(firstPath));
    await runRecoveryAutosave(initialProject, assetRoot, recoveryRoot);

    const updatedBytes = wavBytes(96);
    await writeFile(path.join(assetRoot, firstPath), updatedBytes);
    const expandedProject = projectWithAudioClips(
      audioClip(firstPath),
      audioClip(secondPath, "clip-b"),
    );
    const copyAsset = vi.fn(async (sourceRoot, targetRoot, relativePath) => {
      const { copyRecoveryAsset } = await import("./recovery-autosave");
      await copyRecoveryAsset(sourceRoot, targetRoot, relativePath);
    });

    await runRecoveryAutosave(expandedProject, assetRoot, recoveryRoot, {
      copyAsset,
    });

    expect(copyAsset.mock.calls.map((call) => call[2])).toEqual([
      firstPath,
      secondPath,
    ]);
    expect(
      new Uint8Array(await readFile(path.join(recoveryRoot, firstPath))),
    ).toEqual(updatedBytes);
    expect(
      new Uint8Array(await readFile(path.join(recoveryRoot, secondPath))),
    ).toEqual(wavBytes(48));
  });

  it("prunes stale assets only after the project document is committed", async () => {
    const userData = await makeTempDir();
    const assetRoot = path.join(userData, "working");
    const recoveryRoot = path.join(userData, "recovery");
    const keepPath = "assets/keep.wav";
    const stalePath = "assets/stale.wav";
    await writeAsset(assetRoot, keepPath, wavBytes(32));
    await writeAsset(assetRoot, stalePath, wavBytes(32));

    const initialProject = projectWithAudioClips(
      audioClip(keepPath),
      audioClip(stalePath, "clip-stale"),
    );
    await runRecoveryAutosave(initialProject, assetRoot, recoveryRoot);

    const reducedProject = projectWithAudioClips(audioClip(keepPath));
    const events: string[] = [];
    await runRecoveryAutosave(reducedProject, assetRoot, recoveryRoot, {
      onBeforeProjectCommit: async () => {
        events.push("before-project");
        await expect(
          readFile(path.join(recoveryRoot, stalePath)),
        ).resolves.toBeInstanceOf(Buffer);
      },
      onAfterProjectCommit: async () => {
        events.push("after-project");
        await expect(
          readFile(path.join(recoveryRoot, stalePath)),
        ).resolves.toBeInstanceOf(Buffer);
      },
    });

    expect(events).toEqual(["before-project", "after-project"]);
    await expect(readFile(path.join(recoveryRoot, stalePath))).rejects.toThrow();
  });

  it("rejects missing referenced assets without replacing the prior recovery document", async () => {
    const userData = await makeTempDir();
    const assetRoot = path.join(userData, "working");
    const recoveryRoot = path.join(userData, "recovery");
    const assetPath = "assets/take.wav";
    await writeAsset(assetRoot, assetPath, wavBytes(32));

    const project = projectWithAudioClips(audioClip(assetPath));
    await runRecoveryAutosave(project, assetRoot, recoveryRoot);
    const previousDocument = await readFile(
      path.join(recoveryRoot, PROJECT_FILENAME),
      "utf8",
    );

    const brokenProject = projectWithAudioClips(
      audioClip("assets/missing.wav", "clip-missing"),
    );
    await expect(
      runRecoveryAutosave(brokenProject, assetRoot, recoveryRoot),
    ).rejects.toBeInstanceOf(RecoveryAutosaveError);
    expect(
      await readFile(path.join(recoveryRoot, PROJECT_FILENAME), "utf8"),
    ).toBe(previousDocument);
  });

  it("autosaves safely in place after restoring recovery", async () => {
    const userData = await makeTempDir();
    const recoveryRoot = path.join(userData, "recovery");
    const assetPath = "assets/take.wav";
    const initialBytes = wavBytes(48);
    await writeAsset(recoveryRoot, assetPath, initialBytes);

    const initialProject = projectWithAudioClips(audioClip(assetPath));
    await runRecoveryAutosave(initialProject, recoveryRoot, recoveryRoot);

    const updatedBytes = wavBytes(80);
    await writeFile(path.join(recoveryRoot, assetPath), updatedBytes);
    const updatedProject = {
      ...initialProject,
      name: "Recovered In Place",
    };
    const copyAsset = vi.fn(async () => undefined);
    await runRecoveryAutosave(updatedProject, recoveryRoot, recoveryRoot, {
      copyAsset,
    });

    expect(copyAsset).not.toHaveBeenCalled();
    expect(
      new Uint8Array(await readFile(path.join(recoveryRoot, assetPath))),
    ).toEqual(updatedBytes);
    expect(
      JSON.parse(
        await readFile(path.join(recoveryRoot, PROJECT_FILENAME), "utf8"),
      ).project.name,
    ).toBe("Recovered In Place");
  });

  it("rejects a referenced symlink during in-place recovery autosave", async () => {
    const userData = await makeTempDir();
    const recoveryRoot = path.join(userData, "recovery");
    const outsideRoot = await makeTempDir();
    const assetPath = "assets/linked.wav";
    await mkdir(path.join(recoveryRoot, ASSETS_DIRECTORY), {
      recursive: true,
    });
    const outsidePath = path.join(outsideRoot, "outside.wav");
    await writeFile(outsidePath, wavBytes(32));
    await symlink(outsidePath, path.join(recoveryRoot, assetPath));

    const project = projectWithAudioClips(audioClip(assetPath));
    await expect(
      runRecoveryAutosave(project, recoveryRoot, recoveryRoot),
    ).rejects.toBeInstanceOf(RecoveryAutosaveError);
    await expect(
      readFile(path.join(recoveryRoot, PROJECT_FILENAME)),
    ).rejects.toThrow();
  });

  it("treats malformed manifests as absent and refreshes manifest metadata", async () => {
    const userData = await makeTempDir();
    const assetRoot = path.join(userData, "working");
    const recoveryRoot = path.join(userData, "recovery");
    const assetPath = "assets/take.wav";
    const data = wavBytes(40);
    await writeAsset(assetRoot, assetPath, data);
    await mkdir(recoveryRoot, { recursive: true });
    await mkdir(path.join(recoveryRoot, ASSETS_DIRECTORY), { recursive: true });
    await writeFile(path.join(recoveryRoot, assetPath), data);
    await writeFile(
      path.join(recoveryRoot, RECOVERY_MANIFEST_FILENAME),
      "{ not json",
      "utf8",
    );

    const project = projectWithAudioClips(audioClip(assetPath));
    const copyAsset = vi.fn(async () => undefined);
    await runRecoveryAutosave(project, assetRoot, recoveryRoot, { copyAsset });

    expect(copyAsset).toHaveBeenCalledWith(assetRoot, recoveryRoot, assetPath);
    expect(await readRecoveryAssetManifest(recoveryRoot)).toEqual({
      version: 1,
      assets: {
        [assetPath]: expect.objectContaining({ size: data.byteLength }),
      },
    });
  });

  it("detects same-path content changes via metadata without rereading bytes", async () => {
    const userData = await makeTempDir();
    const assetRoot = path.join(userData, "working");
    const recoveryRoot = path.join(userData, "recovery");
    const assetPath = "assets/take.wav";
    const initialBytes = wavBytes(40);
    await writeAsset(assetRoot, assetPath, initialBytes);

    const project = projectWithAudioClips(audioClip(assetPath));
    await runRecoveryAutosave(project, assetRoot, recoveryRoot);

    const assetFile = path.join(assetRoot, assetPath);
    const unchangedMtime = (await import("node:fs/promises")).stat(assetFile);
    await writeFile(assetFile, initialBytes);
    const previousMtime = (await unchangedMtime).mtimeMs;
    await utimes(assetFile, previousMtime / 1000 + 10, previousMtime / 1000 + 10);

    const copyAsset = vi.fn(async (sourceRoot, targetRoot, relativePath) => {
      const { copyRecoveryAsset } = await import("./recovery-autosave");
      await copyRecoveryAsset(sourceRoot, targetRoot, relativePath);
    });
    await runRecoveryAutosave(project, assetRoot, recoveryRoot, { copyAsset });

    expect(copyAsset).toHaveBeenCalledWith(assetRoot, recoveryRoot, assetPath);
  });
});
