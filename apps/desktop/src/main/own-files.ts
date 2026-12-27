import { constants } from "node:fs";
import { lstat, mkdir, readFile, unlink } from "node:fs/promises";

/**
 * A project can come from someone else, and its hidden folders can be links to other places on
 * this computer. Composer keeps and deletes its own files in them, so it never follows a link.
 */
export async function isOwnDirectory(directory: string): Promise<boolean> {
  const entry = await lstat(directory).catch(() => null);
  return entry?.isDirectory() ?? false;
}

/** Puts a real folder in place of a link. What the link points to stays as it is. */
export async function makeOwnDirectory(directory: string): Promise<void> {
  const entry = await lstat(directory).catch(() => null);
  if (entry?.isSymbolicLink()) await unlink(directory);
  await mkdir(directory, { recursive: true });
}

/** Fails for a link, as it does for a missing file. */
export function readOwnFile(filePath: string): Promise<string> {
  return readFile(filePath, { encoding: "utf8", flag: constants.O_RDONLY | constants.O_NOFOLLOW });
}
