import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  rm,
  type FileHandle,
} from "node:fs/promises";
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

type OpenReadableProjectAsset = {
  filePath: string;
  handle: FileHandle;
  fileStat: Stats;
};

async function openReadableProjectAsset(
  assetRoot: string,
  relativeAssetPath: string,
): Promise<OpenReadableProjectAsset> {
  const normalized = assertRelativeAssetPath(relativeAssetPath);
  const assetsRoot = path.join(assetRoot, ASSETS_DIRECTORY);
  const targetPath = path.join(assetRoot, normalized);
  const resolvedAssetsRoot = await assertAssetsRoot(assetRoot);
  await assertNoSymlinkedPath(assetsRoot, targetPath);
  const resolvedTarget = await realpath(targetPath);
  if (
    resolvedTarget !== resolvedAssetsRoot &&
    !resolvedTarget.startsWith(`${resolvedAssetsRoot}${path.sep}`)
  ) {
    throw new AssetPathError("Asset path escapes project assets directory.");
  }
  const entry = await lstat(targetPath);
  if (!entry.isFile()) {
    throw new AssetPathError("Audio asset path is not a regular file.");
  }

  const handle = await open(
    targetPath,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const fileStat = await handle.stat();
    if (!fileStat.isFile()) {
      throw new AssetPathError("Audio asset path is not a regular file.");
    }
    return { filePath: targetPath, handle, fileStat };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

/**
 * Read inexpensive asset metadata after validating that the path is a regular,
 * non-symlinked file contained by the canonical project assets directory.
 */
export async function statReadableProjectAsset(
  assetRoot: string,
  relativeAssetPath: string,
): Promise<{ size: number; mtimeMs: number }> {
  const readable = await openReadableProjectAsset(
    assetRoot,
    relativeAssetPath,
  );
  try {
    return {
      size: readable.fileStat.size,
      mtimeMs: readable.fileStat.mtimeMs,
    };
  } finally {
    await readable.handle.close();
  }
}

/**
 * Read a validated project asset into memory without following symlinks.
 */
export async function readProjectAsset(
  assetRoot: string,
  relativeAssetPath: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const readable = await openReadableProjectAsset(assetRoot, relativeAssetPath);
  const throwIfAborted = () => {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
  };

  try {
    throwIfAborted();
    const size = readable.fileStat.size;
    if (size <= 0) {
      throw new AssetPathError("Audio asset file is empty.");
    }
    if (size > maxBytes) {
      throw new AssetPathError(
        `Audio asset exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
      );
    }

    const data = new Uint8Array(size);
    let offset = 0;
    const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, size));
    while (offset < size) {
      throwIfAborted();
      const toRead = Math.min(buffer.byteLength, size - offset);
      const { bytesRead } = await readable.handle.read(
        buffer,
        0,
        toRead,
        offset,
      );
      if (bytesRead === 0) {
        throw new AssetPathError("Audio asset read ended unexpectedly.");
      }
      data.set(buffer.subarray(0, bytesRead), offset);
      offset += bytesRead;
    }
    return data;
  } finally {
    await readable.handle.close();
  }
}

/**
 * Copy a project asset between roots without following symlinks or escaping
 * the canonical assets directory.
 */
export async function copyProjectAsset(
  sourceRoot: string,
  targetRoot: string,
  relativeAssetPath: string,
): Promise<void> {
  const normalized = assertRelativeAssetPath(relativeAssetPath);
  const targetPath = path.join(targetRoot, normalized);
  if (
    path.resolve(sourceRoot, normalized) === path.resolve(targetPath)
  ) {
    await statReadableProjectAsset(sourceRoot, normalized);
    return;
  }

  const targetAssetsRoot = path.join(targetRoot, ASSETS_DIRECTORY);
  await mkdir(targetAssetsRoot, { recursive: true });
  const resolvedTargetAssetsRoot = await assertAssetsRoot(targetRoot);
  const parentDirectory = path.dirname(targetPath);
  await mkdir(parentDirectory, { recursive: true });
  const resolvedParent = await realpath(parentDirectory);
  if (
    resolvedParent !== resolvedTargetAssetsRoot &&
    !resolvedParent.startsWith(`${resolvedTargetAssetsRoot}${path.sep}`)
  ) {
    throw new AssetPathError("Asset path escapes project assets directory.");
  }
  await assertNoSymlinkedPath(targetAssetsRoot, parentDirectory);

  const temporaryPath = `${targetPath}.copy-${randomUUID()}.tmp`;
  let sourceHandle: FileHandle | null = null;
  let targetHandle: FileHandle | null = null;
  let temporaryCreated = false;
  try {
    const readable = await openReadableProjectAsset(sourceRoot, normalized);
    sourceHandle = readable.handle;
    targetHandle = await open(
      temporaryPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    );
    temporaryCreated = true;

    const buffer = Buffer.allocUnsafe(64 * 1024);
    while (true) {
      const { bytesRead } = await sourceHandle.read(
        buffer,
        0,
        buffer.byteLength,
        null,
      );
      if (bytesRead === 0) break;

      let written = 0;
      while (written < bytesRead) {
        const result = await targetHandle.write(
          buffer,
          written,
          bytesRead - written,
          null,
        );
        written += result.bytesWritten;
      }
    }

    await targetHandle.close();
    targetHandle = null;
    await sourceHandle.close();
    sourceHandle = null;
    await rename(temporaryPath, targetPath);
    temporaryCreated = false;
    await assertNoSymlinkedPath(targetAssetsRoot, targetPath);
  } finally {
    await targetHandle?.close().catch(() => undefined);
    await sourceHandle?.close().catch(() => undefined);
    if (temporaryCreated) {
      await rm(temporaryPath, { force: true }).catch(() => undefined);
    }
  }
}
