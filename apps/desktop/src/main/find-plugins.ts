import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import type { InstalledPlugin } from "../shared/native-engine";

const EXTENSION = ".vst3";
/** Long enough for macOS to check a plugin that it sees for the first time. */
const MAX_WAIT_MS = 20_000;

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

/**
 * The plugins that play notes and run on this computer. Each is asked in a process of its own, so
 * one that crashes is only left out.
 */
export async function findPlugins(
  enginePath: string,
  folders: readonly string[],
): Promise<InstalledPlugin[]> {
  const paths = (await Promise.all(folders.map(pluginPaths))).flat();
  const plugins = await Promise.all(
    paths.map(async (pluginPath) => {
      const isInstrument = await promisify(execFile)(enginePath, ["--is-instrument", pluginPath], {
        timeout: MAX_WAIT_MS,
      }).then(
        () => true,
        () => false,
      );
      return isInstrument ? [{ name: path.basename(pluginPath, EXTENSION), path: pluginPath }] : [];
    }),
  );
  const byName = new Map(plugins.flat().map((plugin) => [plugin.name, plugin]));
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}
