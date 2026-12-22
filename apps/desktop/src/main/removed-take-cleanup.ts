import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { Project } from "../renderer/lib/project";
import { parseProjectFile } from "../shared/project-file";
import { deleteProjectAsset } from "./project-asset-write";
import { manualBackupDirectory } from "./project-manual-backup";
import { collectReferencedAudioAssetPaths } from "./recovery-autosave";

/** Audio the project's backups play. Throws if any backup cannot be read. */
async function assetsUsedByBackups(projectDirectory: string): Promise<string[]> {
  const directory = manualBackupDirectory(projectDirectory);
  const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const assets = await Promise.all(
    names
      .filter((name) => name.endsWith(".composer"))
      .map(async (name) => {
        const contents = await readFile(path.join(directory, name), "utf8");
        const { project } = parseProjectFile(JSON.parse(contents) as unknown);
        return collectReferencedAudioAssetPaths(project);
      }),
  );
  return assets.flat();
}

/**
 * Deletes the files of takes the user removed. Runs when a project opens, because
 * undo cannot bring a take back after that. Files a backup still plays are kept.
 */
export async function deleteRemovedTakes(
  projectDirectory: string,
  project: Project,
): Promise<Project> {
  const { removedTakeAssets, ...rest } = project;
  if (!removedTakeAssets) return project;
  try {
    const inUse = new Set(collectReferencedAudioAssetPaths(project));
    const removed = removedTakeAssets.filter((asset) => !inUse.has(asset));
    const inBackups = new Set(await assetsUsedByBackups(projectDirectory));
    const kept = removed.filter((asset) => inBackups.has(asset));
    await Promise.all(
      removed
        .filter((asset) => !inBackups.has(asset))
        .map((asset) => deleteProjectAsset(projectDirectory, asset)),
    );
    return kept.length > 0 ? { ...rest, removedTakeAssets: kept } : rest;
  } catch {
    // Cleaning up can wait. Opening the project cannot fail because of it.
    return project;
  }
}
