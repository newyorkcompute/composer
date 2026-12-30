import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { pluginListSchema, WRONG_PROCESSOR_EXIT_CODE } from "@composer/engine";

import type { InstalledPlugin } from "../shared/native-engine";

const EXTENSION = ".vst3";
/** Long enough for macOS to check a plugin that it sees for the first time. */
const MAX_WAIT_MS = 20_000;
const MAX_AT_ONCE = 8;
const PROCESSOR = process.arch === "arm64" ? "Apple silicon" : "Intel";

/** Makers may put their plugins in a folder of their own. */
async function pluginPaths(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    entries.map((entry) => {
      const entryPath = path.join(folder, entry.name);
      if (entry.name.endsWith(EXTENSION)) return [entryPath];
      return entry.isDirectory() ? pluginPaths(entryPath) : [];
    }),
  );
  return found.flat();
}

/** What is in a file. It is read in a process of its own, so one that crashes is only left out. */
async function pluginsIn(enginePath: string, pluginPath: string): Promise<InstalledPlugin[]> {
  // People know a plugin by its file.
  const fileName = path.basename(pluginPath, EXTENSION);
  try {
    const { stdout } = await promisify(execFile)(enginePath, ["--list-plugins", pluginPath], {
      timeout: MAX_WAIT_MS,
    });
    const found = pluginListSchema.parse(JSON.parse(stdout));
    // Some makers put all of theirs in one file. An instrument that comes first there still goes by
    // its file, since songs from before know it that way.
    return found.map(({ name, ...plugin }, index) => {
      const isMain = index === 0 && (found.length === 1 || plugin.kind === "instrument");
      return { ...plugin, name: isMain ? fileName : name, path: pluginPath };
    });
  } catch (error) {
    // Common with older plugins, and nothing to look into, unlike any other failure.
    if (error instanceof Error && "code" in error && error.code === WRONG_PROCESSOR_EXIT_CODE) {
      console.warn(`Skipped ${fileName}: it has no ${PROCESSOR} version.`);
    } else {
      console.warn(`${pluginPath} can’t be used as a plugin.`, error);
    }
    return [];
  }
}

/** The instruments and effects that run on this computer. */
export async function findPlugins(
  enginePath: string,
  folders: readonly string[],
): Promise<InstalledPlugin[]> {
  const paths = (await Promise.all(folders.map(pluginPaths))).flat();
  const plugins: InstalledPlugin[][] = [];
  const waiting = paths.entries();
  // Someone may have hundreds, which would slow each other down if they all ran at once.
  const readNext = async () => {
    for (const [index, pluginPath] of waiting) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one at a time
      plugins[index] = await pluginsIn(enginePath, pluginPath);
    }
  };
  await Promise.all(Array.from({ length: MAX_AT_ONCE }, readNext));
  const byName = new Map(plugins.flat().map((plugin) => [`${plugin.kind} ${plugin.name}`, plugin]));
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}
