import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { WRONG_PROCESSOR_EXIT_CODE } from "@composer/engine";

import { findPlugins } from "./find-plugins";

/** Stands in for the engine: each plugin's file says what is in it. */
const FAKE_ENGINE = `#!${process.execPath}
if (process.argv[2] !== "--list-plugins") process.exit(1);
if (process.argv[3].endsWith("Old.vst3")) process.exit(${WRONG_PROCESSOR_EXIT_CODE});
process.stdout.write(require("node:fs").readFileSync(process.argv[3] + "/list.json"));
`;

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "composer-plugins-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

it("finds the instruments and effects, also in a maker's folder, and leaves out what fails", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const enginePath = path.join(directory, "engine");
  await writeFile(enginePath, FAKE_ENGINE);
  await chmod(enginePath, 0o755);
  const folder = path.join(directory, "VST3");
  const files = {
    "Synth B.vst3": [{ classId: "b", name: "Synth B (x64)", kind: "instrument" }],
    "Maker/Synth A.vst3": [{ classId: "a", name: "Synth A", kind: "instrument" }],
    "Shell.vst3": [
      { classId: "c", name: "Shell Delay", kind: "effect" },
      { classId: "d", name: "Shell Comp", kind: "effect" },
    ],
    "Bundle.vst3": [
      { classId: "f", name: "Bundle Synth", kind: "instrument" },
      { classId: "g", name: "Bundle FX", kind: "effect" },
    ],
    "MIDI tool.vst3": [],
    "Broken.vst3": null,
    "Old.vst3": null,
    "Synth notes": [{ classId: "e", name: "Not a plugin", kind: "effect" }],
  };
  for (const [name, list] of Object.entries(files)) {
    await mkdir(path.join(folder, name), { recursive: true });
    if (list) await writeFile(path.join(folder, name, "list.json"), JSON.stringify(list));
  }
  const at = (name: string) => path.join(folder, name);
  expect(await findPlugins(enginePath, [folder, path.join(directory, "missing")])).toEqual([
    { name: "Bundle", path: at("Bundle.vst3"), classId: "f", kind: "instrument" },
    { name: "Bundle FX", path: at("Bundle.vst3"), classId: "g", kind: "effect" },
    { name: "Shell Comp", path: at("Shell.vst3"), classId: "d", kind: "effect" },
    { name: "Shell Delay", path: at("Shell.vst3"), classId: "c", kind: "effect" },
    { name: "Synth A", path: at("Maker/Synth A.vst3"), classId: "a", kind: "instrument" },
    { name: "Synth B", path: at("Synth B.vst3"), classId: "b", kind: "instrument" },
  ]);
  expect(warn).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^Skipped Old: it has no .+ version\.$/));
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("Broken.vst3"), expect.any(Error));
});
