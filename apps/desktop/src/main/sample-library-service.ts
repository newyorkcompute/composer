import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { dialog, type BrowserWindow } from "electron";

import { isAudioFileName, extensionOf } from "../shared/import-file-types";
import { assertSupportedAudioBytes } from "../shared/import-file-signatures";
import { assertImportFileSize } from "../shared/import-limits";
import {
  inferSampleTags,
  SAMPLE_LIBRARY_MAX_DEPTH,
  SAMPLE_LIBRARY_MAX_ENTRIES,
  type SampleLibraryEntry,
  type SampleLibraryRoot,
  type SampleLibraryScanProgress,
  type SampleLibraryScanResult,
} from "../shared/sample-library";

const LIBRARY_FILENAME = "sample-library.json";
const SCAN_COUNT_BATCH = 25;
const SCAN_BUILD_BATCH = 50;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

interface RootScanProgress {
  found: number;
  built: number;
  listed: boolean;
}

interface PersistedLibrary {
  roots: SampleLibraryRoot[];
}

function emptyLibrary(): PersistedLibrary {
  return { roots: [] };
}

export function sampleLibraryEntryId(absolutePath: string): string {
  return createHash("sha256").update(absolutePath).digest("hex").slice(0, 32);
}

/**
 * True when `candidate` resolves to a path inside `root`
 * (or is the root itself).
 */
export function isPathInsideRoot(root: string, candidate: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(candidate);
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

export class SampleLibraryService {
  private cache: SampleLibraryScanResult | null = null;
  private cacheKey: string | null = null;
  private latestScanRequest = 0;
  private scanQueue: Promise<void> = Promise.resolve();
  private storeMutationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly userDataDirectory: string) {}

  private get storePath(): string {
    return path.join(this.userDataDirectory, LIBRARY_FILENAME);
  }

  async listRoots(): Promise<SampleLibraryRoot[]> {
    const data = await this.readStore();
    return data.roots;
  }

  async addRoot(parent: BrowserWindow): Promise<SampleLibraryRoot | null> {
    const result = await dialog.showOpenDialog(parent, {
      title: "Add sample folder",
      message: "Choose a folder of audio samples to index.",
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;

    const folderPath = await realpath(path.resolve(result.filePaths[0]));
    const folderStat = await stat(folderPath);
    if (!folderStat.isDirectory()) {
      throw new Error("Selected path is not a folder.");
    }

    return this.enqueueStoreMutation(async () => {
      const data = await this.readPersistedStore();
      const comparableRoots = await Promise.all(
        data.roots.map(async (root) => ({
          root,
          path: await this.canonicalPathOrResolved(root.path),
        })),
      );
      const containingRoot = comparableRoots.find(({ path: rootPath }) =>
        isPathInsideRoot(rootPath, folderPath),
      )?.root;
      if (containingRoot) {
        return containingRoot;
      }

      const root: SampleLibraryRoot = {
        path: folderPath,
        name: path.basename(folderPath),
        addedAt: new Date().toISOString(),
      };
      data.roots = comparableRoots
        .filter(({ path: existingPath }) =>
          !isPathInsideRoot(folderPath, existingPath),
        )
        .map(({ root: existing }) => existing);
      data.roots.push(root);
      await this.writeStore(data);
      this.invalidateCache();
      return root;
    });
  }

  async removeRoot(rootPath: string): Promise<SampleLibraryRoot[]> {
    if (typeof rootPath !== "string" || rootPath.length < 1) {
      throw new Error("Invalid sample library root.");
    }
    const resolved = path.resolve(rootPath);
    return this.enqueueStoreMutation(async () => {
      const data = await this.readPersistedStore();
      const rootsWithComparablePaths = await Promise.all(
        data.roots.map(async (root) => ({
          root,
          path: await this.canonicalPathOrResolved(root.path),
        })),
      );
      data.roots = rootsWithComparablePaths
        .filter(
          ({ path: existingPath }) =>
            !isPathInsideRoot(resolved, existingPath),
        )
        .map(({ root }) => root);
      await this.writeStore(data);
      this.invalidateCache();
      return (await this.readStore()).roots;
    });
  }

  async listEntries(
    forceRefresh = false,
    onProgress?: (progress: SampleLibraryScanProgress) => void,
  ): Promise<SampleLibraryScanResult> {
    if (!forceRefresh) {
      const data = await this.readStore();
      const key = data.roots.map((root) => root.path).join("\0");
      if (this.cache && this.cacheKey === key) {
        return this.cache;
      }
    }

    return this.enqueueScan(async () => {
      const data = await this.readStore();
      const key = data.roots.map((root) => root.path).join("\0");
      if (!forceRefresh && this.cache && this.cacheKey === key) {
        return this.cache;
      }
      return this.scanEntries(data, key, onProgress);
    });
  }

  private async scanEntries(
    data: PersistedLibrary,
    key: string,
    onProgress?: (progress: SampleLibraryScanProgress) => void,
  ): Promise<SampleLibraryScanResult> {
    const scanRequest = this.latestScanRequest + 1;
    this.latestScanRequest = scanRequest;

    const entries: SampleLibraryEntry[] = [];
    const seenEntryIds = new Set<string>();
    let truncated = false;
    let indexed = 0;
    let reportedIndexed = 0;
    let reportedFound = 0;
    const emit = (progress: SampleLibraryScanProgress) => {
      if (!onProgress || scanRequest !== this.latestScanRequest) return;
      const nextIndexed = Math.max(reportedIndexed, progress.indexed);
      const nextFound = Math.max(reportedFound, progress.found, nextIndexed);
      reportedIndexed = nextIndexed;
      reportedFound = nextFound;
      onProgress({
        indexed: nextIndexed,
        found: nextFound,
        total:
          progress.total === null
            ? null
            : Math.max(progress.total, nextIndexed, nextFound),
      });
    };

    for (let rootIndex = 0; rootIndex < data.roots.length; rootIndex += 1) {
      const root = data.roots[rootIndex];
      if (!root) continue;
      const remaining = SAMPLE_LIBRARY_MAX_ENTRIES - entries.length;
      if (remaining <= 0) {
        truncated = true;
        break;
      }
      const isLast = rootIndex === data.roots.length - 1;
      const scanned = await this.scanRoot(
        root.path,
        remaining,
        (local) => {
          const total =
            isLast && local.listed ? indexed + local.found : null;
          emit({
            indexed: indexed + local.built,
            found: indexed + local.found,
            total,
          });
        },
      );
      for (const entry of scanned.entries) {
        if (seenEntryIds.has(entry.id)) continue;
        seenEntryIds.add(entry.id);
        entries.push(entry);
      }
      indexed = entries.length;
      if (scanned.truncated) truncated = true;
    }

    emit({
      indexed: entries.length,
      found: entries.length,
      total: entries.length,
    });

    entries.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );

    const result: SampleLibraryScanResult = {
      entries,
      truncated,
      rootCount: data.roots.length,
    };
    if (scanRequest === this.latestScanRequest) {
      this.cache = result;
      this.cacheKey = key;
    }
    return result;
  }

  async readFile(entryId: string): Promise<{ name: string; data: Uint8Array }> {
    const absolutePath = await this.resolveEntryPath(entryId);
    const originalName = path.basename(absolutePath);
    const handle = await open(
      absolutePath,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
      const fileStat = await handle.stat();
      if (!fileStat.isFile()) {
        throw new Error("Sample library path is not a regular file.");
      }
      assertImportFileSize(fileStat.size, originalName);
      const data = new Uint8Array(await handle.readFile());
      assertSupportedAudioBytes(data, originalName);
      return { name: originalName, data };
    } finally {
      await handle.close();
    }
  }

  /**
   * Resolve an entry id to an absolute path, verifying it sits under a
   * registered library root.
   */
  async resolveEntryPath(entryId: string): Promise<string> {
    if (typeof entryId !== "string" || entryId.length < 8) {
      throw new Error("Invalid sample library entry.");
    }
    const scan = await this.listEntries();
    const entry = scan.entries.find((item) => item.id === entryId);
    if (!entry) {
      throw new Error("Sample not found in library.");
    }
    const canonicalPath = await realpath(entry.absolutePath);
    if (!(await this.isUnderRegisteredRoot(canonicalPath))) {
      throw new Error("Sample path is outside registered library folders.");
    }
    if (!isAudioFileName(entry.absolutePath)) {
      throw new Error("Unsupported sample file type.");
    }
    return canonicalPath;
  }

  isUnderRegisteredRootSync(
    roots: readonly SampleLibraryRoot[],
    candidate: string,
  ): boolean {
    const resolved = path.resolve(candidate);
    return roots.some((root) => isPathInsideRoot(root.path, resolved));
  }

  private async isUnderRegisteredRoot(candidate: string): Promise<boolean> {
    const roots = await this.listRoots();
    const canonicalRoots = await Promise.all(
      roots.map(async (root) => {
        try {
          return { ...root, path: await realpath(root.path) };
        } catch {
          return null;
        }
      }),
    );
    return this.isUnderRegisteredRootSync(
      canonicalRoots.filter((root): root is SampleLibraryRoot => root !== null),
      candidate,
    );
  }

  private async scanRoot(
    rootPath: string,
    maxEntries: number,
    onProgress?: (progress: RootScanProgress) => void,
  ): Promise<{ entries: SampleLibraryEntry[]; truncated: boolean }> {
    let resolvedRoot: string;
    try {
      resolvedRoot = await realpath(rootPath);
    } catch {
      return { entries: [], truncated: false };
    }

    const collected: Array<{
      absolutePath: string;
      relativePath: string;
      fileName: string;
    }> = [];
    let truncated = false;

    const visit = async (dir: string, depth: number): Promise<void> => {
      if (collected.length >= maxEntries) {
        truncated = true;
        return;
      }
      if (depth > SAMPLE_LIBRARY_MAX_DEPTH) return;

      let dirents;
      try {
        dirents = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const dirent of dirents) {
        if (collected.length >= maxEntries) {
          truncated = true;
          return;
        }
        if (dirent.name.startsWith(".")) continue;
        const absolutePath = path.join(dir, dirent.name);
        if (dirent.isDirectory()) {
          await visit(absolutePath, depth + 1);
          continue;
        }
        if (!dirent.isFile()) continue;
        if (!isAudioFileName(dirent.name)) continue;
        if (!isPathInsideRoot(resolvedRoot, absolutePath)) continue;

        const relativePath = path.relative(resolvedRoot, absolutePath);
        collected.push({
          absolutePath,
          relativePath: relativePath.split(path.sep).join("/"),
          fileName: dirent.name,
        });
        if (
          onProgress &&
          (collected.length === 1 || collected.length % SCAN_COUNT_BATCH === 0)
        ) {
          onProgress({ found: collected.length, built: 0, listed: false });
          await yieldToEventLoop();
        }
      }
    };

    await visit(resolvedRoot, 0);
    onProgress?.({ found: collected.length, built: 0, listed: true });

    const entries: SampleLibraryEntry[] = [];
    for (let index = 0; index < collected.length; index += 1) {
      const item = collected[index];
      if (!item) continue;
      entries.push({
        id: sampleLibraryEntryId(item.absolutePath),
        name: path.basename(item.fileName, path.extname(item.fileName)),
        absolutePath: item.absolutePath,
        relativePath: item.relativePath,
        rootPath: resolvedRoot,
        tags: inferSampleTags(item.relativePath),
        extension: extensionOf(item.fileName),
      });
      const built = index + 1;
      const done = built === collected.length;
      if (onProgress && (done || built % SCAN_BUILD_BATCH === 0)) {
        onProgress({ found: collected.length, built, listed: true });
        if (!done) await yieldToEventLoop();
      }
    }

    return { entries, truncated };
  }

  private invalidateCache(): void {
    this.latestScanRequest += 1;
    this.cache = null;
    this.cacheKey = null;
  }

  private enqueueScan<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.scanQueue.then(operation, operation);
    this.scanQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private enqueueStoreMutation<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.storeMutationQueue.then(operation, operation);
    this.storeMutationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async canonicalPathOrResolved(filePath: string): Promise<string> {
    try {
      return await realpath(path.resolve(filePath));
    } catch {
      return path.resolve(filePath);
    }
  }

  private async readPersistedStore(): Promise<PersistedLibrary> {
    try {
      const raw = await readFile(this.storePath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !Array.isArray((parsed as PersistedLibrary).roots)
      ) {
        return emptyLibrary();
      }
      const storedRoots = (parsed as PersistedLibrary).roots.filter(
        (root): root is SampleLibraryRoot =>
          typeof root === "object" &&
          root !== null &&
          typeof root.path === "string" &&
          root.path.length > 0 &&
          typeof root.name === "string" &&
          typeof root.addedAt === "string",
      );
      return { roots: storedRoots };
    } catch {
      return emptyLibrary();
    }
  }

  private async readStore(): Promise<PersistedLibrary> {
    const { roots: storedRoots } = await this.readPersistedStore();
    try {
      const canonicalRoots: SampleLibraryRoot[] = [];
      for (const root of storedRoots) {
        try {
          const canonicalPath = await realpath(path.resolve(root.path));
          const rootStat = await stat(canonicalPath);
          if (!rootStat.isDirectory()) continue;
          canonicalRoots.push({
            ...root,
            path: canonicalPath,
            name: path.basename(canonicalPath) || canonicalPath,
          });
        } catch {
          // Missing and malformed persisted roots are ignored.
        }
      }

      const uniqueRoots = [
        ...new Map(canonicalRoots.map((root) => [root.path, root])).values(),
      ];
      const roots = uniqueRoots.filter(
        (root) =>
          !uniqueRoots.some(
            (candidate) =>
              candidate.path !== root.path &&
              isPathInsideRoot(candidate.path, root.path),
          ),
      );
      return { roots };
    } catch {
      return emptyLibrary();
    }
  }

  private async writeStore(data: PersistedLibrary): Promise<void> {
    await mkdir(path.dirname(this.storePath), { recursive: true });
    const temporaryPath = `${this.storePath}.${Date.now()}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(data, null, 2), "utf8");
    await rename(temporaryPath, this.storePath);
  }
}
