import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import type { Project } from "@composer/song";
import { pathExists } from "./path-exists";
import { placeFile } from "./place-file";
import {
  collectReferencedAudioAssetPaths,
  copyRecoveryAsset,
  PROJECT_FILENAME,
} from "./recovery-autosave";

const SOURCE_FILENAME = "recovery-source.json";

const recoverySourceSchema = z.object({
  version: z.literal(1),
  /** The folder the song worked from. It also holds the chat, which is saved there right away. */
  folder: z.string().refine(path.isAbsolute),
  /** Whether that is a project the person saved, not the working folder of a new song. */
  isSaved: z.boolean(),
});

export type RecoverySource = Omit<z.infer<typeof recoverySourceSchema>, "version">;

export async function writeRecoverySource(
  recoveryRoot: string,
  source: RecoverySource,
): Promise<void> {
  await mkdir(recoveryRoot, { recursive: true });
  await placeFile(path.join(recoveryRoot, SOURCE_FILENAME), (temporaryPath) =>
    writeFile(temporaryPath, JSON.stringify({ version: 1, ...source }), "utf8"),
  );
}

/** Null for a recovery copy from an older version of Composer, which has no such file. */
export async function readRecoverySource(
  recoveryRoot: string,
): Promise<RecoverySource | null> {
  try {
    const contents = await readFile(path.join(recoveryRoot, SOURCE_FILENAME), "utf8");
    const { folder, isSaved } = recoverySourceSchema.parse(JSON.parse(contents));
    return { folder, isSaved };
  } catch {
    return null;
  }
}

/**
 * Whether a recovered song can carry on in the folder it came from. Puts back audio that is
 * missing there. False if the folder is gone, for example because its drive is disconnected.
 */
export async function canResumeInSource(
  recoveryRoot: string,
  source: RecoverySource,
  project: Project,
): Promise<boolean> {
  const mustExist = source.isSaved
    ? path.join(source.folder, PROJECT_FILENAME)
    : source.folder;
  if (!(await pathExists(mustExist))) return false;
  try {
    for (const assetPath of collectReferencedAudioAssetPaths(project)) {
      if (await pathExists(path.join(source.folder, assetPath))) continue;
      await copyRecoveryAsset(recoveryRoot, source.folder, assetPath);
    }
    return true;
  } catch (error) {
    console.error("Could not put recovered audio back in its project:", error);
    return false;
  }
}
