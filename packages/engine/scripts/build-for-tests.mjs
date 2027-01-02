import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { buildEngine } from "./build.mjs";

const root = path.resolve(import.meta.dirname, "..");
export const testPluginPath = path.join(root, "build/test-plugin.vst3");

/** A VST3 plugin is a folder, laid out in its own way for each system. */
function buildTestPlugin() {
  const isMac = process.platform === "darwin";
  const linuxFolder = process.arch === "arm64" ? "aarch64-linux" : "x86_64-linux";
  const program = path.join(
    testPluginPath,
    "Contents",
    isMac ? "MacOS/test-plugin" : `${linuxFolder}/test-plugin.so`,
  );
  fs.mkdirSync(path.dirname(program), { recursive: true });
  if (isMac) {
    fs.writeFileSync(
      path.join(testPluginPath, "Contents/Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>test-plugin</string>
  <key>CFBundleIdentifier</key><string>composer.test-plugin</string>
  <key>CFBundlePackageType</key><string>BNDL</string>
</dict></plist>`,
    );
  }
  const { status } = spawnSync(
    "c++",
    [
      "-std=c++20",
      "-Wall",
      "-Wextra",
      "-Werror",
      "-fPIC",
      isMac ? "-bundle" : "-shared",
      path.join(root, "test/test-plugin.cpp"),
      "-o",
      program,
    ],
    { stdio: "inherit" },
  );
  if (status !== 0) throw new Error("Could not compile the test plugin.");
}

/** Plays pretend microphones into a `LiveInput`, which real ones only reach on a Mac. */
export const liveInputTestPath = path.join(root, "build/live-input-test");

function buildLiveInputTest() {
  const sources = ["test/live-input-test.cpp", "native/live-input.cpp"];
  const { status } = spawnSync(
    "c++",
    [
      "-std=c++20",
      "-O2",
      "-Wall",
      "-Wextra",
      "-Werror",
      ...sources.map((name) => path.join(root, name)),
      "-o",
      liveInputTestPath,
    ],
    { stdio: "inherit" },
  );
  if (status !== 0) throw new Error("Could not compile the test of the live input.");
}

export default async function setup() {
  await buildEngine();
  buildTestPlugin();
  buildLiveInputTest();
}
