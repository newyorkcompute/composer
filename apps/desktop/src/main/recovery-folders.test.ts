import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";

import { tempDirMaker } from "../test/temp-dirs";
import { recoveryFolder, windowsToRecover } from "./recovery-folders";

const makeTempDir = tempDirMaker();

it("finds each window whose song was left behind", async () => {
  const userData = await makeTempDir();
  expect(await windowsToRecover(path.join(userData, "missing"))).toEqual([]);
  // The name that a version with one window wrote.
  expect(path.basename(recoveryFolder(userData, 1))).toBe("recovery");

  for (const folder of [10, 2, 1].map((number) => recoveryFolder(userData, number))) {
    await mkdir(folder);
    await writeFile(path.join(folder, "project.composer"), "{}");
  }
  await mkdir(recoveryFolder(userData, 3));
  await mkdir(path.join(userData, "recovery-old"));
  expect(await windowsToRecover(userData)).toEqual([1, 2, 10]);
});
