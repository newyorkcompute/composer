import { readdir } from "node:fs/promises";
import path from "node:path";

import { pathExists } from "./path-exists";
import { PROJECT_FILENAME } from "./recovery-autosave";

/** Where a window keeps the copy of its song for after a crash. Windows are numbered from 1. */
export function recoveryFolder(userDataDirectory: string, windowNumber: number): string {
  return path.join(userDataDirectory, windowNumber === 1 ? "recovery" : `recovery-${windowNumber}`);
}

/** The windows whose song was left behind when Composer last ended, lowest number first. */
export async function windowsToRecover(userDataDirectory: string): Promise<number[]> {
  const names = await readdir(userDataDirectory).catch((): string[] => []);
  const numbers = names.flatMap((name) => {
    const match = /^recovery(?:-(\d+))?$/.exec(name);
    return match ? [Number(match[1] ?? 1)] : [];
  });
  const isLeft = await Promise.all(
    numbers.map((number) => pathExists(path.join(recoveryFolder(userDataDirectory, number), PROJECT_FILENAME))),
  );
  return numbers.filter((_, index) => isLeft[index]).sort((a, b) => a - b);
}
