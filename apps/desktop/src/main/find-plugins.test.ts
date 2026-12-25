import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { findPlugins } from "./find-plugins";

/** Stands in for the engine: takes plugins with "Synth" in their name for instruments. */
const FAKE_ENGINE = `#!${process.execPath}
process.exit(process.argv[2] === "--is-instrument" && process.argv[3].includes("Synth") ? 0 : 1);
`;

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "composer-plugins-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

it("finds the instruments, also in a maker's folder, and leaves out the rest", async () => {
  const enginePath = path.join(directory, "engine");
  await writeFile(enginePath, FAKE_ENGINE);
  await chmod(enginePath, 0o755);
  const folder = path.join(directory, "VST3");
  for (const name of ["Reverb.vst3", "Synth B.vst3", "Maker/Synth A.vst3", "Synth notes"]) {
    await mkdir(path.join(folder, name), { recursive: true });
  }
  expect(await findPlugins(enginePath, [folder, path.join(directory, "missing")])).toEqual([
    { name: "Synth A", path: path.join(folder, "Maker/Synth A.vst3") },
    { name: "Synth B", path: path.join(folder, "Synth B.vst3") },
  ]);
});
