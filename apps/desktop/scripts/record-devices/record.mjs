/**
 * Records what the browser's audio engine makes of a test sound, for the tests of the native engine
 * to compare with. Run it from `apps/desktop` after changing the sound of a device that both have
 * their own code for: `node scripts/record-devices/record.mjs`. It needs a packaged app.
 */
import fs from "node:fs";
import path from "node:path";
import { build } from "vite";
import { desktopRoot, withComposer } from "../composer-app/app.mjs";

const recordingPath = path.join(desktopRoot, "../../packages/engine/src/browser-devices.json");

const { output } = await build({
  configFile: false,
  logLevel: "warn",
  resolve: { alias: { "@": path.join(desktopRoot, "src/renderer") } },
  build: {
    write: false,
    minify: false,
    lib: {
      entry: path.join(import.meta.dirname, "page.ts"),
      formats: ["iife"],
      name: "devices",
    },
  },
}).then((result) => (Array.isArray(result) ? result[0] : result));

await withComposer(
  async (page) => {
    await page.evaluate(output[0].code);
    const recording = await page.evaluate(() => globalThis.recordDevices());
    fs.writeFileSync(recordingPath, `${JSON.stringify(recording, null, 2)}\n`);
  },
  { extraArgs: ["--mute-audio"] },
);
