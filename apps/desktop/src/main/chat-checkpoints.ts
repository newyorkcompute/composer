import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Project } from "../renderer/lib/project";
import { UNDONE_CHECKPOINT_ID } from "../shared/chat-file";
import { createProjectFile, parseProjectFile } from "../shared/project-file";

/** Hidden directory inside each project with the song as it was before each chat request. */
export const CHECKPOINTS_DIRECTORY = ".composer-checkpoints";
const EXTENSION = ".composer";

export const checkpointsDirectory = (projectDirectory: string): string =>
  path.join(projectDirectory, CHECKPOINTS_DIRECTORY);

const checkpointPath = (projectDirectory: string, id: string): string =>
  path.join(checkpointsDirectory(projectDirectory), `${id}${EXTENSION}`);

export async function listCheckpoints(projectDirectory: string): Promise<string[]> {
  const names = await readdir(checkpointsDirectory(projectDirectory)).catch(() => []);
  return names
    .filter((name) => name.endsWith(EXTENSION))
    .map((name) => name.slice(0, -EXTENSION.length));
}

export async function writeCheckpoint(
  projectDirectory: string,
  id: string,
  project: Project,
): Promise<void> {
  const filePath = checkpointPath(projectDirectory, id);
  const temporaryPath = `${filePath}.tmp`;
  await mkdir(checkpointsDirectory(projectDirectory), { recursive: true });
  await writeFile(temporaryPath, JSON.stringify(createProjectFile(project)), "utf8");
  await rename(temporaryPath, filePath);
}

/** Null if it is gone or damaged. */
export async function readCheckpoint(
  projectDirectory: string,
  id: string,
): Promise<Project | null> {
  try {
    const contents = await readFile(checkpointPath(projectDirectory, id), "utf8");
    return parseProjectFile(JSON.parse(contents) as unknown).project;
  } catch {
    return null;
  }
}

/** Leaves the undone song alone: it is written before the chat that needs it. */
export async function deleteCheckpointsExcept(
  projectDirectory: string,
  keptIds: readonly string[],
): Promise<void> {
  const kept = new Set([...keptIds, UNDONE_CHECKPOINT_ID]);
  const ids = await listCheckpoints(projectDirectory);
  await Promise.all(
    ids
      .filter((id) => !kept.has(id))
      .map((id) => rm(checkpointPath(projectDirectory, id), { force: true })),
  );
}
