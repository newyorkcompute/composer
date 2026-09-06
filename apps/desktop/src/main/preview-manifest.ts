import { randomUUID } from "node:crypto";
import {
  constants,
  lstat,
  open,
  readdir,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import path from "node:path";

import {
  PREVIEW_MANIFEST_FILENAME,
  PREVIEW_MANIFEST_VERSION,
  MAX_PREVIEW_MANIFEST_BYTES,
  MAX_PREVIEW_MANIFEST_ENTRIES,
  type PreviewManifestCleanupResult,
  type PreviewManifestMigrationResult,
  type PreviewManifestV1,
  type SyncPreviewManifestInput,
} from "../shared/preview-manifest";
import {
  assertRelativeAssetPath,
  AssetPathError,
  deleteProjectAsset,
} from "./project-asset-write";

export class PreviewManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewManifestError";
  }
}

function manifestPath(assetRoot: string): string {
  return path.join(assetRoot, PREVIEW_MANIFEST_FILENAME);
}

function quarantinePath(assetRoot: string): string {
  return path.join(
    assetRoot,
    `${PREVIEW_MANIFEST_FILENAME}.corrupt-${randomUUID()}`,
  );
}

export function parsePreviewManifest(raw: unknown): PreviewManifestV1 | null {
  if (typeof raw !== "object" || raw === null) return null;
  const candidate = raw as Partial<PreviewManifestV1>;
  if (candidate.version !== PREVIEW_MANIFEST_VERSION) return null;
  if (
    typeof candidate.projectGeneration !== "number" ||
    !Number.isInteger(candidate.projectGeneration) ||
    candidate.projectGeneration < 1
  ) {
    return null;
  }
  if (candidate.projectId !== undefined && typeof candidate.projectId !== "string") {
    return null;
  }
  if (!Array.isArray(candidate.assets)) return null;
  if (candidate.assets.length > MAX_PREVIEW_MANIFEST_ENTRIES) return null;

  const assets: string[] = [];
  const seen = new Set<string>();
  for (const entry of candidate.assets) {
    if (typeof entry !== "string") return null;
    try {
      const normalized = assertRelativeAssetPath(entry);
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      assets.push(normalized);
    } catch {
      return null;
    }
  }

  return {
    version: PREVIEW_MANIFEST_VERSION,
    projectId: candidate.projectId,
    projectGeneration: candidate.projectGeneration,
    assets,
  };
}

export const MAX_STALE_WORKING_ROOT_SCAN = 32;

async function readManifestBytes(assetRoot: string): Promise<Buffer | null> {
  const filePath = manifestPath(assetRoot);
  let handle;
  try {
    handle = await open(
      filePath,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    const fileStat = await handle.stat();
    if (!fileStat.isFile()) return null;
    if (fileStat.size > MAX_PREVIEW_MANIFEST_BYTES) {
      throw new PreviewManifestError("Preview manifest exceeds size limit.");
    }
    const bytes = Buffer.alloc(fileStat.size);
    let offset = 0;
    while (offset < fileStat.size) {
      const { bytesRead } = await handle.read(bytes, offset, fileStat.size - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return bytes;
  } catch (error) {
    if (error instanceof PreviewManifestError) throw error;
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

async function readManifestFile(assetRoot: string): Promise<PreviewManifestV1 | null> {
  try {
    await assertManifestRoot(assetRoot);
  } catch (error) {
    if (error instanceof PreviewManifestError) throw error;
    return null;
  }
  const bytes = await readManifestBytes(assetRoot);
  if (!bytes) return null;
  try {
    return parsePreviewManifest(JSON.parse(bytes.toString("utf8")) as unknown);
  } catch {
    throw new PreviewManifestError("Preview manifest is not valid JSON.");
  }
}

async function assertManifestRoot(assetRoot: string): Promise<void> {
  const filePath = manifestPath(assetRoot);
  try {
    const entry = await lstat(filePath);
    if (entry.isSymbolicLink()) {
      throw new PreviewManifestError("Refusing to use a symlinked preview manifest.");
    }
  } catch (error) {
    if (error instanceof PreviewManifestError) throw error;
    return;
  }
  const resolvedRoot = await realpath(assetRoot);
  const resolvedManifest = await realpath(filePath);
  const relative = path.relative(resolvedRoot, resolvedManifest);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new PreviewManifestError("Preview manifest escapes project root.");
  }
}

export async function writePreviewManifest(
  assetRoot: string,
  input: SyncPreviewManifestInput,
): Promise<void> {
  const assets: string[] = [];
  const seen = new Set<string>();
  for (const entry of input.assets) {
    const normalized = assertRelativeAssetPath(entry);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    assets.push(normalized);
    if (assets.length > MAX_PREVIEW_MANIFEST_ENTRIES) {
      throw new PreviewManifestError("Preview manifest exceeds entry limit.");
    }
  }

  const payload: PreviewManifestV1 = {
    version: PREVIEW_MANIFEST_VERSION,
    projectId: input.projectId,
    projectGeneration: input.projectGeneration,
    assets,
  };
  const contents = JSON.stringify(payload);
  if (Buffer.byteLength(contents, "utf8") > MAX_PREVIEW_MANIFEST_BYTES) {
    throw new PreviewManifestError("Preview manifest exceeds size limit.");
  }

  await assertManifestRoot(assetRoot);
  const filePath = manifestPath(assetRoot);
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  const handle = await open(
    temporaryPath,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await handle.writeFile(contents, "utf8");
  } finally {
    await handle.close();
  }
  await rename(temporaryPath, filePath);
  const entry = await lstat(filePath);
  if (entry.isSymbolicLink()) {
    await rm(filePath, { force: true });
    throw new PreviewManifestError("Refusing to use a symlinked preview manifest.");
  }
}

export async function removePreviewManifest(assetRoot: string): Promise<void> {
  await rm(manifestPath(assetRoot), { force: true });
}

async function quarantineCorruptManifest(assetRoot: string): Promise<void> {
  const source = manifestPath(assetRoot);
  try {
    await rename(source, quarantinePath(assetRoot));
  } catch {
    await rm(source, { force: true });
  }
}

export async function cleanupStalePreviewManifest(
  assetRoot: string,
  committedAssetAllowlist: ReadonlySet<string>,
): Promise<PreviewManifestCleanupResult> {
  let manifest: PreviewManifestV1 | null;
  try {
    manifest = await readManifestFile(assetRoot);
  } catch {
    await quarantineCorruptManifest(assetRoot);
    return {
      discardedStalePreview: false,
      removedAssetCount: 0,
      quarantinedCorruptManifest: true,
    };
  }
  if (!manifest) {
    return { discardedStalePreview: false, removedAssetCount: 0 };
  }

  let removedAssetCount = 0;
  for (const assetPath of manifest.assets) {
    if (committedAssetAllowlist.has(assetPath)) continue;
    try {
      await deleteProjectAsset(assetRoot, assetPath);
      removedAssetCount += 1;
    } catch (error) {
      if (error instanceof AssetPathError) continue;
      throw error;
    }
  }

  await removePreviewManifest(assetRoot);
  return {
    discardedStalePreview: removedAssetCount > 0,
    removedAssetCount,
  };
}

export async function rejectPreviewManifestAssets(
  assetRoot: string,
  projectGeneration: number,
): Promise<{ deleted: string[]; failures: string[] }> {
  let manifest: PreviewManifestV1 | null;
  try {
    manifest = await readManifestFile(assetRoot);
  } catch {
    await quarantineCorruptManifest(assetRoot);
    return { deleted: [], failures: [] };
  }
  if (!manifest) {
    return { deleted: [], failures: [] };
  }
  if (manifest.projectGeneration !== projectGeneration) {
    return { deleted: [], failures: [] };
  }

  const deleted: string[] = [];
  const failures: string[] = [];
  for (const assetPath of manifest.assets) {
    try {
      await deleteProjectAsset(assetRoot, assetPath);
      deleted.push(assetPath);
    } catch {
      failures.push(assetPath);
    }
  }
  await removePreviewManifest(assetRoot);
  return { deleted, failures };
}

export async function migratePreviewManifest(
  sourceRoot: string,
  targetRoot: string,
): Promise<PreviewManifestMigrationResult> {
  let manifest: PreviewManifestV1 | null;
  try {
    manifest = await readManifestFile(sourceRoot);
  } catch (error) {
    await quarantineCorruptManifest(sourceRoot);
    if (error instanceof PreviewManifestError) {
      if (error.message.includes("symlink")) {
        return { status: "quarantined", reason: "symlink" };
      }
      if (error.message.includes("size limit")) {
        return { status: "quarantined", reason: "oversized" };
      }
    }
    return { status: "quarantined", reason: "corrupt" };
  }
  if (!manifest) {
    return { status: "skipped", reason: "missing" };
  }

  try {
    await writePreviewManifest(targetRoot, {
      projectId: manifest.projectId,
      projectGeneration: manifest.projectGeneration,
      assets: manifest.assets,
    });
  } catch {
    return { status: "failed", reason: "write" };
  }

  try {
    await removePreviewManifest(sourceRoot);
  } catch {
    // Target manifest is authoritative; leave source cleanup for later scans.
  }
  return { status: "migrated" };
}

export async function scanStaleWorkingProjectManifests(
  userDataDirectory: string,
  excludeAssetRoot: string,
): Promise<PreviewManifestCleanupResult> {
  const workingRoot = path.join(userDataDirectory, "working-projects");
  let removedAssetCount = 0;
  let quarantinedCorruptManifest = false;
  let entries: string[] = [];
  try {
    entries = await readdir(workingRoot);
  } catch {
    return { discardedStalePreview: false, removedAssetCount: 0 };
  }

  const resolvedExclude = path.resolve(excludeAssetRoot);
  let scanned = 0;
  for (const entry of entries) {
    if (scanned >= MAX_STALE_WORKING_ROOT_SCAN) break;
    const candidateRoot = path.join(workingRoot, entry);
    let entryStat;
    try {
      entryStat = await lstat(candidateRoot);
    } catch {
      continue;
    }
    if (entryStat.isSymbolicLink() || !entryStat.isDirectory()) continue;
    if (path.resolve(candidateRoot) === resolvedExclude) continue;
    scanned += 1;
    try {
      const result = await cleanupStalePreviewManifest(
        candidateRoot,
        new Set<string>(),
      );
      removedAssetCount += result.removedAssetCount;
      if (result.quarantinedCorruptManifest) {
        quarantinedCorruptManifest = true;
      }
    } catch {
      quarantinedCorruptManifest = true;
    }
  }

  return {
    discardedStalePreview: removedAssetCount > 0,
    removedAssetCount,
    quarantinedCorruptManifest: quarantinedCorruptManifest || undefined,
  };
}
