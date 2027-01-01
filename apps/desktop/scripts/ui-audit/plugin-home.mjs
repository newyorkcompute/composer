import fs from "node:fs";
import path from "node:path";

import { desktopRoot } from "../composer-app/app.mjs";

/** The home folder of someone who has one plugin, which the engine's own tests use too. */
export const PLUGIN_HOME = path.join(desktopRoot, "out/plugin-home");
export const PLUGIN_NAME = "test-plugin";

export async function installPlugin() {
  // Only the scenes that need it wait for the compiler.
  const { default: build, testPluginPath } = await import("@composer/engine/build-for-tests");
  await build();
  const folder = path.join(PLUGIN_HOME, "Library/Audio/Plug-Ins/VST3");
  fs.cpSync(testPluginPath, path.join(folder, `${PLUGIN_NAME}.vst3`), { recursive: true });
}
