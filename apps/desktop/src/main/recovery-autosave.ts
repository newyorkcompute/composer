import {
  access,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { clipAssetPaths } from "@composer/song/clip-take-assets";
import { trackSampleAssetPaths } from "@composer/song/track-samples";
import { createProjectFile } from "@composer/song/project-file";
import type { Project } from "@composer/song";
import {
  assertRelativeAssetPath,
  AssetPathError,
  copyProjectAsset,
  statReadableProjectAsset,
} from "./project-asset-write";

export const PROJECT_FILENAME = "project.composer";
export const ASSETS_DIRECTORY = "assets";
export const RECOVERY_MANIFEST_FILENAME = ".recovery-assets-manifest.json";

export type AssetFingerprint = {
  size: number;
  mtimeMs: number;
};

export type RecoveryAssetManifest = {
  version: 1;
  assets: Record<string, AssetFingerprint>;
};

export type RecoveryAssetSyncPlan = {
  copyPaths: readonly string[];
  prunePaths: readonly string[];
  nextManifest: RecoveryAssetManifest;
};

export class RecoveryAutosaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecoveryAutosaveError";
  }
}

function fingerprintEquals(
  left: AssetFingerprint | undefined,
  right: AssetFingerprint | undefined,
): boolean {
  return (
    left !== undefined &&
    right !== undefined &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs
  );
}

export function collectReferencedAudioAssetPaths(project: Project): string[] {
  const paths = new Set<string>();
  for (const track of project.tracks) {
    const trackPaths =
      track.kind === "audio" ? track.clips.flatMap(clipAssetPaths) : trackSampleAssetPaths(track);
    for (const assetPath of trackPaths) {
      const normalized = assetPath.trim();
      if (normalized.length === 0) continue;
      paths.add(assertRelativeAssetPath(normalized));
    }
  }
  return [...paths].sort();
}

export function parseRecoveryAssetManifest(
  raw: unknown,
): RecoveryAssetManifest | null {
  if (typeof raw !== "object" || raw === null) return null;
  const candidate = raw as Partial<RecoveryAssetManifest>;
  if (candidate.version !== 1 || typeof candidate.assets !== "object") {
    return null;
  }
  if (candidate.assets === null) return null;

  const assets: Record<string, AssetFingerprint> = {};
  for (const [assetPath, fingerprint] of Object.entries(candidate.assets)) {
    try {
      assertRelativeAssetPath(assetPath);
    } catch {
      return null;
    }
    if (
      typeof fingerprint !== "object" ||
      fingerprint === null ||
      typeof fingerprint.size !== "number" ||
      !Number.isFinite(fingerprint.size) ||
      typeof fingerprint.mtimeMs !== "number" ||
      !Number.isFinite(fingerprint.mtimeMs)
    ) {
      return null;
    }
    assets[assetPath] = {
      size: fingerprint.size,
      mtimeMs: fingerprint.mtimeMs,
    };
  }

  return { version: 1, assets };
}

export function planRecoveryAssetSync(options: {
  referencedPaths: readonly string[];
  sourceFingerprints: ReadonlyMap<string, AssetFingerprint>;
  recoveryFingerprints: ReadonlyMap<string, AssetFingerprint>;
  manifest: RecoveryAssetManifest | null;
  inPlace: boolean;
}): RecoveryAssetSyncPlan {
  const {
    referencedPaths,
    sourceFingerprints,
    recoveryFingerprints,
    manifest,
    inPlace,
  } = options;

  const referencedSet = new Set(referencedPaths);
  const copyPaths: string[] = [];
  const nextAssets: Record<string, AssetFingerprint> = {};

  for (const assetPath of referencedPaths) {
    const sourceFingerprint = sourceFingerprints.get(assetPath);
    if (!sourceFingerprint) {
      throw new RecoveryAutosaveError(
        `Referenced audio asset is missing from the project: ${assetPath}`,
      );
    }

    const recoveryFingerprint = recoveryFingerprints.get(assetPath);
    const manifestFingerprint = manifest?.assets[assetPath];
    const sourceUnchanged = fingerprintEquals(
      manifestFingerprint,
      sourceFingerprint,
    );
    const recoveryPresent =
      recoveryFingerprint !== undefined &&
      (manifestFingerprint === undefined ||
        recoveryFingerprint.size === manifestFingerprint.size);

    const needsCopy =
      !inPlace &&
      (manifest === null ||
        manifestFingerprint === undefined ||
        !sourceUnchanged ||
        !recoveryPresent);

    if (needsCopy) {
      copyPaths.push(assetPath);
    }

    nextAssets[assetPath] = sourceFingerprint;
  }

  // In place these are the project's own files, which undo can still bring back.
  const prunePaths = inPlace ? [] : [
    ...new Set([
      ...[...recoveryFingerprints.keys()].filter(
        (assetPath) => !referencedSet.has(assetPath),
      ),
      ...Object.keys(manifest?.assets ?? {}).filter(
        (assetPath) => !referencedSet.has(assetPath),
      ),
    ]),
  ].sort();

  return {
    copyPaths,
    prunePaths,
    nextManifest: { version: 1, assets: nextAssets },
  };
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function atomicWrite(filePath: string, contents: string): Promise<void> {
  const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporaryPath, contents, "utf8");
  await rename(temporaryPath, filePath);
}

export async function readRecoveryAssetManifest(
  recoveryRoot: string,
): Promise<RecoveryAssetManifest | null> {
  const manifestPath = path.join(recoveryRoot, RECOVERY_MANIFEST_FILENAME);
  if (!(await exists(manifestPath))) return null;
  try {
    const raw = JSON.parse(
      await readFile(manifestPath, "utf8"),
    ) as unknown;
    return parseRecoveryAssetManifest(raw);
  } catch {
    return null;
  }
}

async function listRecoveryAssetPaths(recoveryRoot: string): Promise<string[]> {
  const assetsRoot = path.join(recoveryRoot, ASSETS_DIRECTORY);
  if (!(await exists(assetsRoot))) return [];

  const discovered: string[] = [];
  async function walk(relativeDirectory: string): Promise<void> {
    const absoluteDirectory = path.join(assetsRoot, relativeDirectory);
    const entries = await readdir(absoluteDirectory, { withFileTypes: true });
    for (const entry of entries) {
      const relativePath = relativeDirectory
        ? path.posix.join(
            relativeDirectory.replaceAll("\\", "/"),
            entry.name,
          )
        : entry.name;
      if (entry.isDirectory()) {
        await walk(relativePath);
        continue;
      }
      if (!entry.isFile()) continue;
      discovered.push(
        assertRelativeAssetPath(`${ASSETS_DIRECTORY}/${relativePath}`),
      );
    }
  }

  await walk("");
  return discovered.sort();
}

function isMissingFileError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return error.code === "ENOENT" || error.code === "ENOTDIR";
}

async function collectFingerprints(
  assetRoot: string,
  assetPaths: readonly string[],
): Promise<Map<string, AssetFingerprint>> {
  const fingerprints = new Map<string, AssetFingerprint>();
  for (const assetPath of assetPaths) {
    try {
      const fingerprint = await statReadableProjectAsset(
        assetRoot,
        assetPath,
      );
      fingerprints.set(assetPath, fingerprint);
    } catch (error) {
      if (!isMissingFileError(error)) throw error;
    }
  }
  return fingerprints;
}

export type RecoveryAutosaveCopyAsset = (
  sourceRoot: string,
  targetRoot: string,
  relativeAssetPath: string,
) => Promise<void>;

export type RecoveryAutosaveHooks = {
  copyAsset?: RecoveryAutosaveCopyAsset;
  onBeforeProjectCommit?: () => void | Promise<void>;
  onAfterProjectCommit?: () => void | Promise<void>;
};

export async function copyRecoveryAsset(
  sourceRoot: string,
  targetRoot: string,
  relativeAssetPath: string,
): Promise<void> {
  await copyProjectAsset(sourceRoot, targetRoot, relativeAssetPath);
}

export async function runRecoveryAutosave(
  project: Project,
  assetRoot: string,
  recoveryRoot: string,
  hooks: RecoveryAutosaveHooks = {},
): Promise<void> {
  const referencedPaths = collectReferencedAudioAssetPaths(project);
  const inPlace = path.resolve(assetRoot) === path.resolve(recoveryRoot);

  let sourceFingerprints: Map<string, AssetFingerprint>;
  try {
    sourceFingerprints = await collectFingerprints(assetRoot, referencedPaths);
  } catch (error) {
    if (error instanceof AssetPathError) {
      throw new RecoveryAutosaveError(error.message);
    }
    throw error;
  }
  for (const assetPath of referencedPaths) {
    if (!sourceFingerprints.has(assetPath)) {
      throw new RecoveryAutosaveError(
        `Referenced audio asset is missing from the project: ${assetPath}`,
      );
    }
  }

  await mkdir(recoveryRoot, { recursive: true });
  await mkdir(path.join(recoveryRoot, ASSETS_DIRECTORY), { recursive: true });

  const manifest = await readRecoveryAssetManifest(recoveryRoot);
  const recoveryAssetPaths = await listRecoveryAssetPaths(recoveryRoot);
  let recoveryFingerprints: Map<string, AssetFingerprint>;
  try {
    recoveryFingerprints = await collectFingerprints(
      recoveryRoot,
      [...new Set([...referencedPaths, ...recoveryAssetPaths])],
    );
  } catch (error) {
    if (error instanceof AssetPathError) {
      throw new RecoveryAutosaveError(error.message);
    }
    throw error;
  }

  const plan = planRecoveryAssetSync({
    referencedPaths,
    sourceFingerprints,
    recoveryFingerprints,
    manifest,
    inPlace,
  });

  const copyAsset = hooks.copyAsset ?? copyRecoveryAsset;
  for (const assetPath of plan.copyPaths) {
    try {
      await copyAsset(assetRoot, recoveryRoot, assetPath);
    } catch (error) {
      if (error instanceof AssetPathError) {
        throw new RecoveryAutosaveError(error.message);
      }
      throw error;
    }
  }

  await hooks.onBeforeProjectCommit?.();

  await atomicWrite(
    path.join(recoveryRoot, PROJECT_FILENAME),
    JSON.stringify(createProjectFile(project), null, 2),
  );

  await hooks.onAfterProjectCommit?.();

  for (const assetPath of plan.prunePaths) {
    const targetPath = path.join(recoveryRoot, assetPath);
    await rm(targetPath, { force: true });
  }

  await atomicWrite(
    path.join(recoveryRoot, RECOVERY_MANIFEST_FILENAME),
    JSON.stringify(plan.nextManifest, null, 2),
  );
}

export async function clearRecoveryDirectory(
  recoveryRoot: string,
): Promise<void> {
  await rm(recoveryRoot, { recursive: true, force: true });
}
