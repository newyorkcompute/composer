import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rm } from "node:fs/promises";
import path from "node:path";

const ASSETS_DIRECTORY = "assets";

export class AssetPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssetPathError";
  }
}

export function assertRelativeAssetPath(assetPath: string): string {
  const normalized = assetPath.replaceAll("\\", "/");
  if (
    !normalized.startsWith(`${ASSETS_DIRECTORY}/`) ||
    normalized.includes("..") ||
    path.posix.isAbsolute(normalized) ||
    /^[a-z][a-z0-9+.-]*:/i.test(normalized)
  ) {
    throw new AssetPathError(
      "Audio asset path must stay inside the project assets directory.",
    );
  }
  return normalized;
}

function assertCanonicalChild(root: string, candidate: string): void {
  const relative = path.relative(root, candidate);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new AssetPathError("Asset path escapes project assets directory.");
  }
}

async function assertAssetsRoot(assetRoot: string): Promise<string> {
  const assetsRoot = path.join(assetRoot, ASSETS_DIRECTORY);
  const assetsStat = await lstat(assetsRoot);
  if (assetsStat.isSymbolicLink() || !assetsStat.isDirectory()) {
    throw new AssetPathError(
      "Refusing to use a symlinked or invalid project assets directory.",
    );
  }

  const resolvedProjectRoot = await realpath(assetRoot);
  const resolvedAssetsRoot = await realpath(assetsRoot);
  assertCanonicalChild(resolvedProjectRoot, resolvedAssetsRoot);
  return resolvedAssetsRoot;
}

async function assertNoSymlinkedPath(
  assetsRoot: string,
  candidate: string,
): Promise<void> {
  const relative = path.relative(assetsRoot, candidate);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new AssetPathError("Asset path escapes project assets directory.");
  }

  let current = assetsRoot;
  for (const component of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    const entry = await lstat(current);
    if (entry.isSymbolicLink()) {
      throw new AssetPathError("Refusing to use a symlinked asset path.");
    }
  }
}

/**
 * Write bytes into the project assets directory without following symlinks
 * or escaping the canonical assets root.
 */
export async function writeProjectAsset(
  assetRoot: string,
  relativeAssetPath: string,
  data: Uint8Array,
): Promise<string> {
  const normalized = assertRelativeAssetPath(relativeAssetPath);
  const assetsRoot = path.join(assetRoot, ASSETS_DIRECTORY);
  await mkdir(assetsRoot, { recursive: true });
  const resolvedAssetsRoot = await assertAssetsRoot(assetRoot);

  const targetPath = path.join(assetRoot, normalized);
  const parentDirectory = path.dirname(targetPath);
  await mkdir(parentDirectory, { recursive: true });
  const resolvedParent = await realpath(parentDirectory);
  if (
    resolvedParent !== resolvedAssetsRoot &&
    !resolvedParent.startsWith(`${resolvedAssetsRoot}${path.sep}`)
  ) {
    throw new AssetPathError("Asset path escapes project assets directory.");
  }
  await assertNoSymlinkedPath(assetsRoot, parentDirectory);

  const handle = await open(
    targetPath,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
  );
  try {
    await handle.writeFile(data);
  } finally {
    await handle.close();
  }

  await assertNoSymlinkedPath(assetsRoot, targetPath);
  return normalized;
}

export async function deleteProjectAsset(
  assetRoot: string,
  relativeAssetPath: string,
): Promise<void> {
  const normalized = assertRelativeAssetPath(relativeAssetPath);
  const assetsRoot = path.join(assetRoot, ASSETS_DIRECTORY);
  const targetPath = path.join(assetRoot, normalized);

  try {
    const resolvedAssetsRoot = await assertAssetsRoot(assetRoot);
    await assertNoSymlinkedPath(assetsRoot, targetPath);
    const resolvedTarget = await realpath(targetPath);
    if (
      resolvedTarget !== resolvedAssetsRoot &&
      !resolvedTarget.startsWith(`${resolvedAssetsRoot}${path.sep}`)
    ) {
      throw new AssetPathError("Asset path escapes project assets directory.");
    }
  } catch (error) {
    if (error instanceof AssetPathError) {
      throw error;
    }
    return;
  }

  await rm(targetPath, { force: true });
}
