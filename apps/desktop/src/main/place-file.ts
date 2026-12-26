import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import path from "node:path";

/** Writes a file whole or not at all. */
export async function placeFile(
  target: string,
  write: (temporaryPath: string) => Promise<void>,
): Promise<void> {
  const temporaryPath = path.join(path.dirname(target), `.${randomUUID()}.tmp`);
  try {
    await write(temporaryPath);
    await rename(temporaryPath, target);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}
