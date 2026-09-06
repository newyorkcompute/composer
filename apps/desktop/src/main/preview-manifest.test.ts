import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { PREVIEW_MANIFEST_FILENAME } from "../shared/preview-manifest";
import {
  cleanupStalePreviewManifest,
  parsePreviewManifest,
  rejectPreviewManifestAssets,
  writePreviewManifest,
} from "./preview-manifest";
import { writeProjectAsset } from "./project-asset-write";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "composer-preview-manifest-"));
  tempDirs.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("parsePreviewManifest", () => {
  it("rejects malicious and absolute asset paths", () => {
    expect(
      parsePreviewManifest({
        version: 1,
        projectGeneration: 1,
        assets: ["../secrets.wav"],
      }),
    ).toBeNull();
    expect(
      parsePreviewManifest({
        version: 1,
        projectGeneration: 1,
        assets: ["/etc/passwd"],
      }),
    ).toBeNull();
  });

  it("deduplicates valid asset paths", () => {
    expect(
      parsePreviewManifest({
        version: 1,
        projectGeneration: 2,
        assets: ["assets/a.wav", "assets/a.wav", "assets/b.wav"],
      }),
    ).toEqual({
      version: 1,
      projectGeneration: 2,
      assets: ["assets/a.wav", "assets/b.wav"],
    });
  });
});

describe("preview manifest cleanup", () => {
  it("preserves committed referenced assets and deletes only staged orphans", async () => {
    const root = await makeTempDir();
    await writeProjectAsset(root, "assets/staged.wav", new Uint8Array([1, 2, 3]));
    await writeProjectAsset(root, "assets/committed.wav", new Uint8Array([4, 5, 6]));
    await writePreviewManifest(root, {
      projectGeneration: 1,
      assets: ["assets/staged.wav", "assets/committed.wav"],
    });

    const result = await cleanupStalePreviewManifest(
      root,
      new Set(["assets/committed.wav"]),
    );

    expect(result.discardedStalePreview).toBe(true);
    expect(result.removedAssetCount).toBe(1);
    await expect(readFile(path.join(root, "assets/staged.wav"))).rejects.toThrow();
    await expect(readFile(path.join(root, PREVIEW_MANIFEST_FILENAME))).rejects.toThrow();
  });

  it("quarantines corrupt manifests without deleting arbitrary assets", async () => {
    const root = await makeTempDir();
    await writeProjectAsset(root, "assets/safe.wav", new Uint8Array([1]));
    await writeFile(
      path.join(root, PREVIEW_MANIFEST_FILENAME),
      "{ not-json",
      "utf8",
    );

    const result = await cleanupStalePreviewManifest(root, new Set());
    expect(result.discardedStalePreview).toBe(false);
    expect(result.quarantinedCorruptManifest).toBe(true);
    await expect(readFile(path.join(root, "assets/safe.wav"))).resolves.toBeDefined();
    await expect(readFile(path.join(root, PREVIEW_MANIFEST_FILENAME))).rejects.toThrow();
  });

  it("quarantines symlinked manifest paths during cleanup", async () => {
    const root = await makeTempDir();
    const outside = await makeTempDir();
    const linkTarget = path.join(outside, PREVIEW_MANIFEST_FILENAME);
    await writeFile(linkTarget, "{}", "utf8");
    await symlink(linkTarget, path.join(root, PREVIEW_MANIFEST_FILENAME));

    const result = await cleanupStalePreviewManifest(root, new Set());
    expect(result).toEqual({
      discardedStalePreview: false,
      removedAssetCount: 0,
      quarantinedCorruptManifest: true,
    });
    await expect(readFile(path.join(root, PREVIEW_MANIFEST_FILENAME))).rejects.toThrow();
  });

  it("delete reject manifest assets for the matching generation only", async () => {
    const root = await makeTempDir();
    await writeProjectAsset(root, "assets/take.wav", new Uint8Array([9]));
    await writePreviewManifest(root, {
      projectGeneration: 3,
      assets: ["assets/take.wav"],
    });

    const wrongGeneration = await rejectPreviewManifestAssets(root, 2);
    expect(wrongGeneration.deleted).toEqual([]);
    await expect(readFile(path.join(root, "assets/take.wav"))).resolves.toBeDefined();

    const result = await rejectPreviewManifestAssets(root, 3);
    expect(result.deleted).toEqual(["assets/take.wav"]);
    await expect(readFile(path.join(root, "assets/take.wav"))).rejects.toThrow();
  });
});
